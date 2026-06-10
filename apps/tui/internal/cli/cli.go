package cli

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"charm.land/lipgloss/v2"
	"connectrpc.com/connect"
	"github.com/nnc/family-manager/sdk/go/auth/v1/authv1connect"
	"github.com/nnc/family-manager/sdk/go/notes/v1/notesv1connect"

	"github.com/nnc/family-manager/apps/tui/internal/config"
	"github.com/nnc/family-manager/apps/tui/internal/credentials"
	"github.com/nnc/family-manager/apps/tui/internal/i18n"
	"github.com/nnc/family-manager/apps/tui/internal/session"
	"github.com/nnc/family-manager/apps/tui/internal/ui"
)

type App struct {
	Session *session.Session
	Notes   notesv1connect.NotesServiceClient
	Store   *credentials.Store
	Config  config.Config
	Out     io.Writer
	Lang    string
}

func locale(flagLang string, store *credentials.Store) i18n.Locale {
	account := ""
	if store != nil {
		if c, err := store.Load(); err == nil {
			if claims, err := session.ParseClaims(c.AccessToken); err == nil {
				account = claims.Locale
			}
		}
	}
	return i18n.Resolve(flagLang, account, os.Getenv("LANG"))
}

func storeAt(path string) (*credentials.Store, error) {
	if path != "" {
		return &credentials.Store{Path: path}, nil
	}
	return credentials.Default()
}

func (a *App) printer() i18n.Printer {
	return i18n.For(locale(a.Lang, a.Store))
}

func Run(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("fm", flag.ContinueOnError)
	fs.SetOutput(stderr)
	env := fs.String("env", "", "")
	authURL := fs.String("auth-url", "", "")
	notesURL := fs.String("notes-url", "", "")
	credsPath := fs.String("credentials", "", "")
	lang := fs.String("lang", "", "")
	printer := func() i18n.Printer {
		store, err := storeAt(*credsPath)
		if err != nil {
			store = nil
		}
		return i18n.For(locale(*lang, store))
	}
	fs.Usage = func() {
		p := printer()
		for name, key := range map[string]i18n.Key{
			"env":         i18n.FlagEnv,
			"auth-url":    i18n.FlagAuthURL,
			"notes-url":   i18n.FlagNotesURL,
			"credentials": i18n.FlagCredentials,
			"lang":        i18n.FlagLang,
		} {
			fs.Lookup(name).Usage = p.T(key)
		}
		_, _ = fmt.Fprint(fs.Output(), p.T(i18n.Usage))
		fs.PrintDefaults()
	}
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	cfg, err := config.FromEnv(*env)
	if err != nil {
		name := *env
		if name == "" {
			name = os.Getenv("FM_ENV")
		}
		_, _ = fmt.Fprintf(stderr, "fm: %s\n", printer().T(i18n.BadEnvironment, name))
		return 2
	}
	if v := strings.TrimRight(*authURL, "/"); v != "" {
		cfg.Endpoints.Auth = v
	}
	if v := strings.TrimRight(*notesURL, "/"); v != "" {
		cfg.Endpoints.Notes = v
	}

	store, err := storeAt(*credsPath)
	if err != nil {
		_, _ = fmt.Fprintf(stderr, "fm: %v\n", err)
		return 1
	}

	app := New(cfg, store, stdout)
	app.Lang = *lang

	cmd := fs.Arg(0)
	if fs.NArg() > 1 {
		fs.Usage()
		return 2
	}
	switch cmd {
	case "":
		err = ui.Run(ctx, app.Session, app.Notes, app.printer)
	case "login":
		err = app.Login(ctx)
	case "logout":
		err = app.Logout(ctx)
	case "whoami":
		err = app.WhoAmI(ctx)
	case "help":
		fs.SetOutput(stdout)
		fs.Usage()
		return 0
	default:
		_, _ = fmt.Fprintf(stderr, "fm: %s\n", app.printer().T(i18n.UnknownCommand, cmd))
		fs.Usage()
		return 2
	}
	if err != nil {
		_, _ = fmt.Fprintf(stderr, "fm: %s\n", app.printer().Describe(err))
		return 1
	}
	return 0
}

func New(cfg config.Config, store *credentials.Store, out io.Writer) *App {
	httpClient := &http.Client{Timeout: 30 * time.Second}
	authClient := authv1connect.NewAuthServiceClient(httpClient, cfg.Endpoints.Auth, connect.WithProtoJSON())
	sess := session.New(authClient, store)
	notes := notesv1connect.NewNotesServiceClient(httpClient, cfg.Endpoints.Notes,
		connect.WithProtoJSON(),
		connect.WithInterceptors(session.Interceptor(sess)),
	)
	return &App{Session: sess, Notes: notes, Store: store, Config: cfg, Out: out}
}

func (a *App) say(p i18n.Printer, key i18n.Key, args ...any) {
	_, _ = fmt.Fprintln(a.Out, p.T(key, args...))
}

func (a *App) Login(ctx context.Context) error {
	p := a.printer()
	g, err := a.Session.StartDeviceLogin(ctx)
	if err != nil {
		return err
	}
	a.say(p, i18n.YourCode, g.UserCode)
	a.say(p, i18n.ApproveHint)
	if !g.ExpiresAt.IsZero() {
		a.say(p, i18n.CodeExpiresAt, g.ExpiresAt.Local().Format("15:04"))
	}
	a.say(p, i18n.WaitingForApproval)
	if err := a.Session.WaitForApproval(ctx, &g, session.Sleep); err != nil {
		return err
	}
	p = a.printer()
	c, err := a.Session.Claims(ctx)
	if err != nil {
		a.say(p, i18n.SignedIn)
		return nil
	}
	a.say(p, i18n.SignedInAs, displayName(c))
	return nil
}

func (a *App) Logout(ctx context.Context) error {
	p := a.printer()
	err := a.Session.Logout(ctx)
	if errors.Is(err, session.ErrLoggedOut) {
		a.say(p, i18n.NotSignedIn)
		return nil
	}
	if err != nil {
		return p.Error(i18n.NotConfirmed, p.Describe(err))
	}
	a.say(p, i18n.SignedOut)
	return nil
}

func (a *App) WhoAmI(ctx context.Context) error {
	c, err := a.Session.Claims(ctx)
	p := a.printer()
	if errors.Is(err, session.ErrLoggedOut) {
		return p.Error(i18n.RunLogin)
	}
	if err != nil {
		return err
	}
	family := c.FamilyID
	if family == "" {
		family = p.T(i18n.NoFamily)
	}
	rows := [][2]string{{p.T(i18n.LabelUser), c.UserID}}
	if c.Email != "" {
		rows = append(rows, [2]string{p.T(i18n.LabelEmail), c.Email})
	}
	rows = append(rows,
		[2]string{p.T(i18n.LabelFamily), family},
		[2]string{p.T(i18n.LabelServer), a.Config.Endpoints.Auth},
	)
	width := 0
	for _, key := range []i18n.Key{i18n.LabelUser, i18n.LabelEmail, i18n.LabelFamily, i18n.LabelServer} {
		width = max(width, lipgloss.Width(p.T(key)))
	}
	for _, row := range rows {
		_, _ = fmt.Fprintf(a.Out, "%s%s %s\n", row[0], strings.Repeat(" ", width-lipgloss.Width(row[0])), row[1])
	}
	return nil
}

func displayName(c session.Claims) string {
	if c.Email != "" {
		return c.Email
	}
	return c.UserID
}

func Main() int {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	return Run(ctx, os.Args[1:], os.Stdout, os.Stderr)
}
