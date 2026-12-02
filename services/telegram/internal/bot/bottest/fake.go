package bottest

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/nnc/family-manager/services/telegram/db"
	"github.com/nnc/family-manager/services/telegram/internal/session"
	"github.com/nnc/family-manager/services/telegram/internal/telegram"
)

type SentMessage struct {
	ChatID      int64                          `json:"chat_id"`
	MessageID   int64                          `json:"message_id"`
	Text        string                         `json:"text"`
	ParseMode   string                         `json:"parse_mode"`
	ReplyMarkup *telegram.InlineKeyboardMarkup `json:"reply_markup"`
	Edited      bool                           `json:"-"`
}

type API struct {
	Server *httptest.Server

	Mu       sync.Mutex
	Sent     []SentMessage
	Toasts   []string
	Commands []telegram.BotCommand
	Menus    map[string][]telegram.BotCommand
}

func NewAPI(t testing.TB) *API {
	t.Helper()
	f := &API{}

	mux := http.NewServeMux()
	mux.HandleFunc("/bottest-token/getMe", func(w http.ResponseWriter, _ *http.Request) {
		writeResult(w, telegram.User{ID: 1, IsBot: true, Username: "fm_test_bot"})
	})
	mux.HandleFunc("/bottest-token/sendMessage", func(w http.ResponseWriter, r *http.Request) {
		var msg SentMessage
		if err := json.NewDecoder(r.Body).Decode(&msg); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		f.Mu.Lock()
		f.Sent = append(f.Sent, msg)
		f.Mu.Unlock()
		writeResult(w, telegram.Message{MessageID: int64(len(f.Sent))})
	})
	mux.HandleFunc("/bottest-token/editMessageText", func(w http.ResponseWriter, r *http.Request) {
		var msg SentMessage
		if err := json.NewDecoder(r.Body).Decode(&msg); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		msg.Edited = true
		f.Mu.Lock()
		f.Sent = append(f.Sent, msg)
		f.Mu.Unlock()
		writeResult(w, telegram.Message{MessageID: msg.MessageID})
	})
	mux.HandleFunc("/bottest-token/setMyCommands", func(w http.ResponseWriter, r *http.Request) {
		var params struct {
			Commands     []telegram.BotCommand `json:"commands"`
			LanguageCode string                `json:"language_code"`
		}
		_ = json.NewDecoder(r.Body).Decode(&params)
		f.Mu.Lock()
		if params.LanguageCode == "" {
			f.Commands = params.Commands
		}
		if f.Menus == nil {
			f.Menus = map[string][]telegram.BotCommand{}
		}
		f.Menus[params.LanguageCode] = params.Commands
		f.Mu.Unlock()
		writeResult(w, true)
	})
	mux.HandleFunc("/bottest-token/answerCallbackQuery", func(w http.ResponseWriter, r *http.Request) {
		var params struct {
			Text string `json:"text"`
		}
		_ = json.NewDecoder(r.Body).Decode(&params)
		f.Mu.Lock()
		f.Toasts = append(f.Toasts, params.Text)
		f.Mu.Unlock()
		writeResult(w, true)
	})

	f.Server = httptest.NewServer(mux)
	t.Cleanup(f.Server.Close)
	return f
}

func writeResult(w http.ResponseWriter, result any) {
	body, err := json.Marshal(result)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write([]byte(`{"ok":true,"result":` + string(body) + `}`))
}

func (f *API) Client(t testing.TB) *telegram.Client {
	t.Helper()
	client, err := telegram.New(telegram.Options{Token: "test-token", APIBase: f.Server.URL})
	if err != nil {
		t.Fatalf("telegram.New: %v", err)
	}
	return client
}

func (f *API) Texts() []string {
	f.Mu.Lock()
	defer f.Mu.Unlock()
	out := make([]string, len(f.Sent))
	for i, m := range f.Sent {
		out[i] = m.Text
	}
	return out
}

func (f *API) LastMessage(t testing.TB) SentMessage {
	t.Helper()
	f.Mu.Lock()
	defer f.Mu.Unlock()
	if len(f.Sent) == 0 {
		t.Fatal("the bot sent nothing")
	}
	return f.Sent[len(f.Sent)-1]
}

func (f *API) Buttons(t testing.TB) []string {
	t.Helper()
	msg := f.LastMessage(t)
	if msg.ReplyMarkup == nil {
		return nil
	}
	var out []string
	for _, row := range msg.ReplyMarkup.InlineKeyboard {
		for _, b := range row {
			out = append(out, b.Text+"="+b.CallbackData)
		}
	}
	return out
}

func (f *API) LastToast(t testing.TB) string {
	t.Helper()
	f.Mu.Lock()
	defer f.Mu.Unlock()
	if len(f.Toasts) == 0 {
		t.Fatal("no callback was answered")
	}
	return f.Toasts[len(f.Toasts)-1]
}

func (f *API) Last(t testing.TB) string {
	t.Helper()
	texts := f.Texts()
	if len(texts) == 0 {
		t.Fatal("the bot sent nothing")
	}
	return texts[len(texts)-1]
}

type States struct {
	Kind    string
	Payload map[string]string
	Cleared int
	Set     int
}

func (f *States) UpsertChatState(
	_ context.Context, arg db.UpsertChatStateParams,
) (db.ChatState, error) {
	f.Set++
	f.Kind = arg.Kind
	f.Payload = map[string]string{}
	if len(arg.Payload) > 0 {
		_ = json.Unmarshal(arg.Payload, &f.Payload)
	}
	return db.ChatState{Bot: arg.Bot, Kind: arg.Kind, Payload: arg.Payload}, nil
}

func (f *States) GetChatState(
	_ context.Context, _ db.GetChatStateParams,
) (db.ChatState, error) {
	if f.Kind == "" {
		return db.ChatState{}, pgx.ErrNoRows
	}
	body, _ := json.Marshal(f.Payload)
	return db.ChatState{Kind: f.Kind, Payload: body}, nil
}

func (f *States) ClearChatState(_ context.Context, _ db.ClearChatStateParams) (int64, error) {
	f.Cleared++
	f.Kind = ""
	f.Payload = nil
	return 1, nil
}

type Sessions struct {
	Linked   map[int64]*session.Session
	Redeemed []string
	Unlinked []int64
	Expired  []int64
	Err      error
	Approved []string
	Denied   []string
	Decide   error
}

func NewSessions() *Sessions {
	return &Sessions{Linked: map[int64]*session.Session{}}
}

func (f *Sessions) Session(_ context.Context, id int64) (*session.Session, error) {
	if f.Err != nil {
		return nil, f.Err
	}
	s, ok := f.Linked[id]
	if !ok {
		return nil, session.ErrNotLinked
	}
	return s, nil
}

func (f *Sessions) Redeem(
	_ context.Context, linkToken string, from telegram.User, _ int64,
) (*session.Session, error) {
	if f.Err != nil {
		return nil, f.Err
	}
	f.Redeemed = append(f.Redeemed, linkToken)
	s := &session.Session{UserID: "user-1", AccessToken: "access-1"}
	f.Linked[from.ID] = s
	return s, nil
}

func (f *Sessions) ExpireAccess(_ context.Context, id int64) error {
	f.Expired = append(f.Expired, id)
	return nil
}

func (f *Sessions) Unlink(_ context.Context, id int64) error {
	if _, ok := f.Linked[id]; !ok {
		return session.ErrNotLinked
	}
	delete(f.Linked, id)
	f.Unlinked = append(f.Unlinked, id)
	return nil
}

func (f *Sessions) ApproveLogin(_ context.Context, id int64, code string) error {
	if _, ok := f.Linked[id]; !ok {
		return session.ErrNotLinked
	}
	if f.Decide != nil {
		return f.Decide
	}
	f.Approved = append(f.Approved, code)
	return nil
}

func (f *Sessions) DenyLogin(_ context.Context, id int64, code string) error {
	if _, ok := f.Linked[id]; !ok {
		return session.ErrNotLinked
	}
	if f.Decide != nil {
		return f.Decide
	}
	f.Denied = append(f.Denied, code)
	return nil
}

func Message(text string) telegram.Update {
	return telegram.Update{
		UpdateID: 1,
		Message: &telegram.Message{
			MessageID: 1,
			From:      &telegram.User{ID: 42, FirstName: "Ada", Username: "ada"},
			Chat:      telegram.Chat{ID: 42, Type: "private"},
			Text:      text,
		},
	}
}

func Callback(data string, userID ...int64) telegram.Update {
	id := int64(42)
	if len(userID) > 0 {
		id = userID[0]
	}
	return telegram.Update{
		UpdateID: 2,
		CallbackQuery: &telegram.CallbackQuery{
			ID:   "cbq-1",
			From: telegram.User{ID: id, FirstName: "Ada", Username: "ada"},
			Data: data,
			Message: &telegram.Message{
				MessageID: 555,
				Chat:      telegram.Chat{ID: id, Type: "private"},
			},
		},
	}
}

func Contains(t testing.TB, haystack, needle string) {
	t.Helper()
	if !strings.Contains(haystack, needle) {
		t.Fatalf("reply %q does not contain %q", haystack, needle)
	}
}
