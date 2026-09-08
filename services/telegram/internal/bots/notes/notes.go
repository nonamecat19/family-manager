package notes

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"sync"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/sdk/go/notes/v1/notesv1connect"
	"github.com/nnc/family-manager/sdk/go/tasks/v1/tasksv1connect"
	"github.com/nnc/family-manager/services/telegram/internal/bot"
	"github.com/nnc/family-manager/services/telegram/internal/i18n"
)

const (
	intro          = string(i18n.NotesIntro)
	listLimit      = 8
	searchLimit    = 8
	maxTitleRune   = 60
	maxButtonRunes = 40
	stateCapture   = "notes:capture"
	stateSearch    = "notes:search"
)

type client struct {
	rpc   notesv1connect.NotesServiceClient
	tasks tasksv1connect.TasksServiceClient

	mu    sync.Mutex
	chats map[int64]chan struct{}
}

func Bot(httpClient *http.Client, addr, tasksAddr string) bot.Options {
	observe := connect.WithInterceptors(rpc.ObserveClient())
	c := &client{
		rpc:   notesv1connect.NewNotesServiceClient(httpClient, addr, observe),
		chats: map[int64]chan struct{}{},
	}
	if tasksAddr != "" {
		c.tasks = tasksv1connect.NewTasksServiceClient(httpClient, tasksAddr, observe)
	}

	return bot.Options{
		Intro: intro,
		Home:  c.home,
		Commands: []bot.Command{
			{Name: "notes", Help: string(i18n.NotesRecent), Run: private(c.showNotes)},
			{Name: "note", Args: "<text>", Help: string(i18n.NotesNew), Run: private(c.note)},
			{Name: "find", Args: "<query>", Help: string(i18n.NotesSearch), Run: private(c.find)},
			{Name: "notebooks", Help: string(i18n.NotesBooks), Run: private(c.showNotebooks)},
		},
		Callbacks: []bot.Callback{
			{Prefix: "list", Run: private(c.showNotes)},
			{Prefix: "books", Run: private(c.showNotebooks)},
			{Prefix: "new", Run: private(c.askCapture)},
			{Prefix: "search", Run: private(c.askSearch)},
			{Prefix: "open", Run: private(c.open)},
			{Prefix: tickPrefix, Run: private(c.tick)},
		},
		OnText:    private(c.onText),
		OnContent: c.onContent,
	}
}

func private(run bot.Handler) bot.Handler {
	return func(ctx context.Context, cc *bot.Context) error {
		if !cc.Private() {
			return bot.Invalid("%s", cc.T(i18n.NotesPrivateOnly))
		}
		return run(ctx, cc)
	}
}

func (c *client) home(ctx context.Context, cc *bot.Context) (string, bot.Keyboard, error) {
	text := bot.Lines(
		bot.Bold(cc.T(i18n.NotesTitle)),
		"",
		bot.Italic(cc.T(i18n.NotesHint)),
	)
	keyboard := bot.Keyboard{
		bot.Row(bot.Data(cc.T(i18n.NotesNew), "new"), bot.Data(cc.T(i18n.NotesSearch), "search")),
		bot.Row(bot.Data(cc.T(i18n.NotesRecent), "list"), bot.Data(cc.T(i18n.NotesBooks), "books")),
	}
	return text, keyboard, nil
}

func (c *client) askCapture(ctx context.Context, cc *bot.Context) error {
	if err := cc.SetState(ctx, stateCapture, nil); err != nil {
		return err
	}
	return cc.Show(ctx, bot.Lines(
		bot.Bold(cc.T(i18n.NotesNew)),
		"",
		bot.Esc(cc.T(i18n.NotesAskText)),
	), cancelOnly(cc))
}

func (c *client) askSearch(ctx context.Context, cc *bot.Context) error {
	if err := cc.SetState(ctx, stateSearch, nil); err != nil {
		return err
	}
	return cc.Show(ctx, bot.Lines(
		bot.Bold(cc.T(i18n.NotesSearch)),
		"",
		bot.Esc(cc.T(i18n.NotesAskQuery)),
	), cancelOnly(cc))
}

func (c *client) onText(ctx context.Context, cc *bot.Context) error {
	state, ok := cc.State(ctx)
	if !ok {
		return cc.Send(ctx, bot.Italic(cc.T(i18n.OnlyButtons)), nil)
	}

	cc.ClearState(ctx)
	switch state.Kind {
	case stateCapture:
		return c.create(ctx, cc, cc.Args)
	case stateSearch:
		return c.search(ctx, cc, cc.Args)
	default:
		return c.showNotes(ctx, cc)
	}
}

func (c *client) note(ctx context.Context, cc *bot.Context) error {
	body := strings.TrimSpace(cc.Args)
	if body == "" {
		return c.askCapture(ctx, cc)
	}
	return c.create(ctx, cc, body)
}

func (c *client) create(ctx context.Context, cc *bot.Context, body string) error {
	body = strings.TrimSpace(body)
	if body == "" {
		return bot.Invalid("%s", cc.T(i18n.NotesNeedText, "buy a new kettle"))
	}

	note, err := c.saveText(ctx, cc, body, "")
	if err != nil {
		return err
	}

	hint := ""
	if _, rest, _ := strings.Cut(body, "\n"); strings.TrimSpace(rest) != "" {
		hint = cc.T(i18n.NotesRestInBody)
	}
	return saved(ctx, cc, note, hint)
}

func (c *client) find(ctx context.Context, cc *bot.Context) error {
	query := strings.TrimSpace(cc.Args)
	if query == "" {
		return c.askSearch(ctx, cc)
	}
	return c.search(ctx, cc, query)
}

func (c *client) search(ctx context.Context, cc *bot.Context, query string) error {
	query = strings.TrimSpace(query)
	if query == "" {
		return bot.Invalid("%s", cc.T(i18n.NotesAskQuery))
	}

	req := connect.NewRequest(&notesv1.SearchRequest{
		Query: query,
		Facet: notesv1.SearchFacet_SEARCH_FACET_ALL,
		Limit: searchLimit,
	})
	cc.Authorize(req)

	res, err := c.rpc.Search(ctx, req)
	if err != nil {
		return err
	}
	if len(res.Msg.GetHits()) == 0 {
		return cc.Send(ctx, bot.Lines(bot.Bold(cc.T(i18n.NotesSearch)), "",
			cc.T(i18n.NotesNoMatch, bot.Code(query))), backOnly(cc))
	}

	var buttons []bot.Button
	lines := []string{bot.Bold(cc.T(i18n.NotesMatches, query)), ""}
	for _, h := range res.Msg.GetHits() {
		name := fallback(h.GetTitle(), cc.T(i18n.NotesUntitled))
		lines = append(lines, "• "+bot.Bold(name))
		if snippet := strings.TrimSpace(h.GetSnippet()); snippet != "" {
			lines = append(lines, "      "+bot.Italic(snippet))
		}
		buttons = append(buttons, bot.Data(truncate(name, maxButtonRunes), "open:"+h.GetNoteId()))
	}

	keyboard := bot.Keyboard{}.Grid(buttons, 1)
	keyboard = append(keyboard, bot.Row(bot.Data(cc.T(i18n.Menu), "home")))
	return cc.Send(ctx, strings.Join(lines, "\n"), keyboard)
}

func (c *client) showNotes(ctx context.Context, cc *bot.Context) error {
	req := connect.NewRequest(&notesv1.ListNotesRequest{
		Sort:     notesv1.NoteSort_NOTE_SORT_UPDATED,
		PageSize: listLimit,
	})
	cc.Authorize(req)

	res, err := c.rpc.ListNotes(ctx, req)
	if err != nil {
		return err
	}
	if len(res.Msg.GetNotes()) == 0 {
		return cc.Show(ctx, bot.Lines(bot.Bold(cc.T(i18n.NotesRecent)), "",
			bot.Italic(cc.T(i18n.NotesEmpty))), bot.Keyboard{
			bot.Row(bot.Data(cc.T(i18n.NotesNew), "new")),
			bot.Row(bot.Data(cc.T(i18n.Menu), "home")),
		})
	}

	var buttons []bot.Button
	lines := []string{bot.Bold(cc.T(i18n.NotesRecent)), ""}
	for _, n := range res.Msg.GetNotes() {
		lines = append(lines, "• "+bot.Bold(title(cc, n)))
		if preview := strings.TrimSpace(n.GetPreview()); preview != "" {
			lines = append(lines, "      "+bot.Italic(preview))
		}
		if n.GetTaskTotal() > 0 {
			lines = append(lines, fmt.Sprintf("      ☑ %d/%d", n.GetTaskDone(), n.GetTaskTotal()))
		}
		buttons = append(buttons, bot.Data(truncate(title(cc, n), maxButtonRunes), "open:"+n.GetId()))
	}

	keyboard := bot.Keyboard{}.Grid(buttons, 1)
	keyboard = append(keyboard, bot.Row(bot.Data(cc.T(i18n.NotesNew), "new"),
		bot.Data(cc.T(i18n.Menu), "home")))
	return cc.Show(ctx, strings.Join(lines, "\n"), keyboard)
}

func (c *client) showNotebooks(ctx context.Context, cc *bot.Context) error {
	books, err := c.notebooks(ctx, cc)
	if err != nil {
		return err
	}
	if len(books) == 0 {
		return cc.Show(ctx, bot.Lines(bot.Bold(cc.T(i18n.NotesBooks)), "",
			bot.Italic(cc.T(i18n.NotesNoBooks))), backOnly(cc))
	}

	lines := []string{bot.Bold(cc.T(i18n.NotesBooks)), ""}
	for _, n := range books {
		lines = append(lines, fmt.Sprintf("• %s  %s",
			bot.Bold(n.GetName()), bot.Italic(cc.T(i18n.NotesCount, n.GetNoteCount()))))
	}
	return cc.Show(ctx, strings.Join(lines, "\n"), backOnly(cc))
}

func (c *client) notebooks(ctx context.Context, cc *bot.Context) ([]*notesv1.Notebook, error) {
	req := connect.NewRequest(&notesv1.ListNotebooksRequest{})
	cc.Authorize(req)

	res, err := c.rpc.ListNotebooks(ctx, req)
	if err != nil {
		return nil, err
	}
	return res.Msg.GetNotebooks(), nil
}

func backOnly(cc *bot.Context) bot.Keyboard {
	return bot.Keyboard{bot.Row(bot.Data(cc.T(i18n.Menu), "home"))}
}

func cancelOnly(cc *bot.Context) bot.Keyboard {
	return bot.Keyboard{bot.Row(bot.Data(cc.T(i18n.Cancel), "home"))}
}

func title(cc *bot.Context, n *notesv1.Note) string {
	return fallback(strings.TrimSpace(n.GetTitle()), cc.T(i18n.NotesUntitled))
}

func fallback(value, alt string) string {
	if value == "" {
		return alt
	}
	return value
}

func truncate(s string, limit int) string {
	runes := []rune(strings.TrimSpace(s))
	if len(runes) <= limit {
		return string(runes)
	}
	return strings.TrimSpace(string(runes[:limit])) + "…"
}
