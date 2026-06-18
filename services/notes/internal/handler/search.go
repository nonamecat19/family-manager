package handler

import (
	"context"
	"fmt"
	"strconv"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/access"
	"github.com/nnc/family-manager/services/notes/internal/convert"
	"github.com/nnc/family-manager/services/notes/internal/journal"
)

const (
	maxSearchLimit     = 200
	defaultSearchLimit = 20
)

func (h *Handler) Search(ctx context.Context, req *connect.Request[notesv1.SearchRequest]) (*connect.Response[notesv1.SearchResponse], error) {
	var out *notesv1.SearchResponse
	err := h.inRead(ctx, func(tx pgx.Tx) error {
		resp, err := h.runSearch(ctx, tx, req.Msg)
		out = resp
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "search")
	}
	return connect.NewResponse(out), nil
}

func (h *Handler) runSearch(ctx context.Context, tx pgx.Tx, req *notesv1.SearchRequest) (*notesv1.SearchResponse, error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	query := javaTrim(req.GetQuery())
	if query == "" {
		return nil, Refuse(ReasonQueryRequired, "query is required")
	}
	started := time.Now()
	limit := defaultSearchLimit
	if req.GetLimit() > 0 {
		limit = min(int(req.GetLimit()), maxSearchLimit)
	}
	matches, err := journal.FindNotes(ctx, tx, caller.FamilyID, query)
	if err != nil {
		return nil, err
	}
	hits, err := searchVisible(ctx, tx, caller, matches.ByTitle, limit)
	if err != nil {
		return nil, err
	}
	if len(hits) < limit {
		more, err := searchVisible(ctx, tx, caller, matches.Elsewhere, limit-len(hits))
		if err != nil {
			return nil, err
		}
		hits = append(hits, more...)
	}

	kind := req.GetFacet()
	if kind == notesv1.SearchFacet_SEARCH_FACET_UNSPECIFIED {
		kind = notesv1.SearchFacet_SEARCH_FACET_NOTES
	}
	resp := &notesv1.SearchResponse{Hits: []*notesv1.SearchHit{}}
	notebookVisible := map[int64]bool{}
	for _, row := range hits {
		note := row.Note
		blocks := convert.DecodeBlocks(deref(note.Blocks), deref(note.Content))
		hit := &notesv1.SearchHit{
			Kind:    kind,
			NoteId:  strconv.FormatInt(note.ID, 10),
			Title:   note.Title,
			Snippet: convert.PreviewBlocks(blocks),
		}
		if note.GroupID != nil {
			notebookID := *note.GroupID
			hit.NotebookId = strconv.FormatInt(notebookID, 10)
			visible, known := notebookVisible[notebookID]
			if !known {
				grant, err := access.LoadNotebook(ctx, tx, caller.FamilyID, caller.User, access.Notebook{
					ID: notebookID, Owner: row.NotebookOwnerUserID, Home: row.NotebookHome != nil && *row.NotebookHome,
				})
				if err != nil {
					return nil, err
				}
				visible = grant.Visible
				notebookVisible[notebookID] = visible
			}
			if visible && row.NotebookTitle != nil {
				hit.Context = *row.NotebookTitle
			}
		}
		if note.UpdatedAt.Valid {
			hit.UpdatedAt = timestamppb.New(note.UpdatedAt.Time)
		}
		resp.Hits = append(resp.Hits, hit)
	}
	resp.SearchedNotes = int32(len(hits))
	resp.ElapsedMs = int32(time.Since(started).Milliseconds())
	return resp, nil
}

func searchVisible(ctx context.Context, tx pgx.Tx, caller Caller, ids []int64, limit int) ([]db.SearchVisibleNotesRow, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	rows, err := db.New(tx).SearchVisibleNotes(ctx, db.SearchVisibleNotesParams{
		FamilyID: caller.FamilyID, NoteIds: ids, UserID: caller.User, RowLimit: int32(limit),
	})
	if err != nil {
		return nil, fmt.Errorf("search notes: %w", err)
	}
	return rows, nil
}
