package retention

import (
	"context"
	"fmt"

	"github.com/nnc/family-manager/services/capture/db"
)

type memberQueries interface {
	ListRetentionMembers(context.Context) ([]db.ListRetentionMembersRow, error)
}

type databaseMemberLister struct {
	queries memberQueries
}

func NewMemberLister(queries memberQueries) MemberLister {
	return &databaseMemberLister{queries: queries}
}

func (l *databaseMemberLister) ListRetentionMembers(ctx context.Context) ([]Member, error) {
	rows, err := l.queries.ListRetentionMembers(ctx)
	if err != nil {
		return nil, fmt.Errorf("capture retention: list members: %w", err)
	}
	members := make([]Member, len(rows))
	for i, row := range rows {
		members[i] = Member{FamilyID: row.FamilyID, UserID: row.UserID}
	}
	return members, nil
}
