package merge

import (
	"errors"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"google.golang.org/protobuf/proto"
)

const titleKey = ""

var (
	ErrOpRequired       = errors.New("an operation is required")
	ErrUnknownBlockType = errors.New("unknown block type")
	ErrBlockNotFound    = errors.New("block not found")
	ErrRememberedBase   = errors.New("remembered conflict copy has no base revision")
)

type Applied struct {
	BlockID       string
	BaseBefore    *int32
	RevisionAfter *int32
	Kind          notesv1.NoteConflictKind
	NewBlockID    string
}

func (a Applied) Conflicted() bool {
	return a.Kind != notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_UNSPECIFIED
}

type chain struct {
	acceptedBase *int32
	revision     int32
}

type conflictCopy struct {
	base     int32
	blockID  string
	revision int32
}

type Merge struct {
	document   *Document
	author     string
	ids        func() string
	remembered map[string]Applied
	fresh      map[string]Applied
	chains     map[string]chain
	renames    map[string]string
	copies     map[string]conflictCopy
}

func New(document *Document, author string, ids func() string, remembered map[string]Applied) *Merge {
	return &Merge{
		document:   document,
		author:     author,
		ids:        ids,
		remembered: remembered,
		fresh:      map[string]Applied{},
		chains:     map[string]chain{},
		renames:    map[string]string{},
		copies:     map[string]conflictCopy{},
	}
}

func (m *Merge) Fresh() map[string]Applied {
	return m.fresh
}

func (m *Merge) Apply(op *notesv1.NoteOp) (Applied, error) {
	before, ok := m.remembered[op.GetOpId()]
	if !ok {
		before, ok = m.fresh[op.GetOpId()]
	}
	if ok {
		if err := m.replayed(op, before); err != nil {
			return Applied{}, err
		}
		return before, nil
	}
	var applied Applied
	var err error
	switch body := op.GetOp().(type) {
	case *notesv1.NoteOp_SetTitle:
		applied = m.setTitle(body.SetTitle.GetTitle(), body.SetTitle.GetBaseRevision())
	case *notesv1.NoteOp_InsertBlock:
		applied, err = m.insert(body.InsertBlock.GetBlock(), body.InsertBlock.GetAfterBlockId())
	case *notesv1.NoteOp_UpdateBlock:
		applied, err = m.update(body.UpdateBlock.GetBlock(), body.UpdateBlock.GetBaseRevision())
	case *notesv1.NoteOp_SetChecked:
		applied = m.setChecked(body.SetChecked.GetBlockId(), body.SetChecked.GetChecked())
	case *notesv1.NoteOp_MoveBlock:
		applied = m.move(body.MoveBlock.GetBlockId(), body.MoveBlock.GetAfterBlockId())
	case *notesv1.NoteOp_DeleteBlock:
		applied = m.delete(body.DeleteBlock.GetBlockId(), body.DeleteBlock.GetBaseRevision())
	default:
		err = ErrOpRequired
	}
	if err != nil {
		return Applied{}, err
	}
	m.fresh[op.GetOpId()] = applied
	return applied, nil
}

func (m *Merge) replayed(op *notesv1.NoteOp, applied Applied) error {
	if applied.Kind == notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_BLOCK_RENAMED && applied.BlockID != "" {
		m.renames[applied.BlockID] = applied.NewBlockID
	}
	if applied.RevisionAfter == nil {
		return nil
	}
	key := m.current(applied.BlockID)
	if _, title := op.GetOp().(*notesv1.NoteOp_SetTitle); title {
		key = titleKey
	}
	if applied.Kind == notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_BLOCK_COPIED ||
		applied.Kind == notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_TITLE_COPIED {
		index := m.document.indexOf(applied.NewBlockID)
		if index >= 0 && m.document.block(index).GetRevision() == *applied.RevisionAfter {
			if applied.BaseBefore == nil {
				return ErrRememberedBase
			}
			m.copies[key] = conflictCopy{base: *applied.BaseBefore, blockID: applied.NewBlockID,
				revision: *applied.RevisionAfter}
		}
		return nil
	}
	var revision int32
	if key == titleKey {
		revision = m.document.TitleRevision()
	} else {
		index := m.document.indexOf(key)
		if index < 0 {
			return nil
		}
		revision = m.document.block(index).GetRevision()
	}
	if revision == *applied.RevisionAfter {
		m.chains[key] = chain{acceptedBase: applied.BaseBefore, revision: revision}
	}
	return nil
}

func (m *Merge) current(blockID string) string {
	if renamed, ok := m.renames[blockID]; ok {
		return renamed
	}
	return blockID
}

func (m *Merge) seen(key string, base, revision int32) bool {
	if base == revision {
		return true
	}
	earlier, ok := m.chains[key]
	return ok && earlier.revision == revision && (earlier.acceptedBase == nil || *earlier.acceptedBase == base)
}

func (m *Merge) chain(key string, base, previous, revision int32) *int32 {
	accepted := &base
	if earlier, ok := m.chains[key]; ok && earlier.revision == previous {
		accepted = earlier.acceptedBase
	}
	m.chains[key] = chain{acceptedBase: accepted, revision: revision}
	return accepted
}

func (m *Merge) setTitle(title string, base int32) Applied {
	if m.document.Title() == title {
		return Applied{}
	}
	revision := m.document.TitleRevision()
	if m.seen(titleKey, base, revision) {
		m.document.retitle(title)
		accepted := m.chain(titleKey, base, revision, m.document.TitleRevision())
		after := m.document.TitleRevision()
		return Applied{BlockID: titleKey, BaseBefore: accepted, RevisionAfter: &after}
	}
	return m.keepBoth(titleKey, base, &notesv1.Block{
		Type:                 notesv1.BlockType_BLOCK_TYPE_PARAGRAPH,
		Text:                 title,
		ConflictOfTitle:      true,
		ConflictAuthorUserId: m.author,
	}, 0, notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_TITLE_COPIED)
}

func (m *Merge) insert(block *notesv1.Block, after string) (Applied, error) {
	incoming, err := content(block)
	if err != nil {
		return Applied{}, err
	}
	incoming.Id = block.GetId()
	requested := incoming.GetId()
	id := requested
	existing := -1
	if id != "" {
		existing = m.document.indexOf(id)
	}
	if existing >= 0 && sameContent(m.document.block(existing), incoming) {
		return Applied{}, nil
	}
	renamed := id == "" || existing >= 0
	if renamed {
		id = m.newID()
	}
	position := m.document.positionAfter(m.current(after), len(m.document.blocks))
	if renamed && requested != "" {
		m.renames[requested] = id
	}
	revision := m.document.nextRevision()
	stored, err := content(incoming)
	if err != nil {
		return Applied{}, err
	}
	stored.Id = id
	stored.Revision = revision
	m.document.insert(position, stored)
	m.chains[id] = chain{revision: revision}
	if renamed {
		return Applied{BlockID: requested, RevisionAfter: &revision,
			Kind: notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_BLOCK_RENAMED, NewBlockID: id}, nil
	}
	return Applied{BlockID: id, RevisionAfter: &revision}, nil
}

func (m *Merge) update(block *notesv1.Block, base int32) (Applied, error) {
	incoming, err := content(block)
	if err != nil {
		return Applied{}, err
	}
	incoming.Id = block.GetId()
	id := m.current(incoming.GetId())
	index := m.document.indexOf(id)
	if index < 0 {
		revision := m.document.nextRevision()
		position := m.document.restoredPosition(id)
		restored, err := content(block)
		if err != nil {
			return Applied{}, err
		}
		restored.Id = id
		restored.Revision = revision
		m.document.insert(position, restored)
		m.chains[id] = chain{acceptedBase: &base, revision: revision}
		return Applied{BlockID: id, BaseBefore: &base, RevisionAfter: &revision,
			Kind: notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_BLOCK_RESTORED}, nil
	}
	stored := m.document.block(index)
	if block.GetFormatting() == nil {
		incoming = inheriting(stored, incoming)
	}
	if sameContent(stored, incoming) {
		return Applied{}, nil
	}
	current := m.seen(id, base, stored.GetRevision())
	if current || sameText(stored, incoming) {
		revision := m.document.nextRevision()
		next := proto.CloneOf(stored)
		next.Formatting = nil
		next.Type = incoming.GetType()
		next.Text = incoming.GetText()
		next.Level = incoming.GetLevel()
		next.ImageUrl = incoming.GetImageUrl()
		next.Language = incoming.GetLanguage()
		next.Revision = revision
		if incoming.GetFormatting() != nil {
			next.Formatting = incoming.GetFormatting()
		}
		m.document.set(index, next)
		if !current {
			return Applied{}, nil
		}
		accepted := m.chain(id, base, stored.GetRevision(), revision)
		return Applied{BlockID: id, BaseBefore: accepted, RevisionAfter: &revision}, nil
	}
	conflicting, err := content(incoming)
	if err != nil {
		return Applied{}, err
	}
	conflicting.ConflictOfBlockId = id
	conflicting.ConflictAuthorUserId = m.author
	return m.keepBoth(id, base, conflicting, index+1, notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_BLOCK_COPIED), nil
}

func (m *Merge) keepBoth(key string, base int32, incoming *notesv1.Block, position int,
	kind notesv1.NoteConflictKind) Applied {
	earlier, ok := m.copies[key]
	index := -1
	if ok && earlier.base == base {
		index = m.document.indexOf(earlier.blockID)
	}
	var id string
	var revision int32
	if index >= 0 && m.document.block(index).GetRevision() == earlier.revision {
		existing := m.document.block(index)
		id = existing.GetId()
		revision = existing.GetRevision()
		if !sameContent(existing, incoming) {
			revision = m.document.nextRevision()
			next := proto.CloneOf(incoming)
			next.Id = id
			next.Checked = existing.GetChecked()
			next.TaskId = existing.GetTaskId()
			next.Revision = revision
			m.document.set(index, next)
		}
	} else if same := m.sameCopy(incoming); same != nil {
		id = same.GetId()
		revision = same.GetRevision()
	} else {
		id = m.newID()
		revision = m.document.nextRevision()
		next := proto.CloneOf(incoming)
		next.Id = id
		next.Revision = revision
		m.document.insert(position, next)
	}
	m.copies[key] = conflictCopy{base: base, blockID: id, revision: revision}
	return Applied{BlockID: key, BaseBefore: &base, RevisionAfter: &revision, Kind: kind, NewBlockID: id}
}

func (m *Merge) sameCopy(incoming *notesv1.Block) *notesv1.Block {
	for _, block := range m.document.blocks {
		if block.GetConflictOfBlockId() == incoming.GetConflictOfBlockId() &&
			block.GetConflictOfTitle() == incoming.GetConflictOfTitle() &&
			block.GetConflictAuthorUserId() == m.author &&
			sameText(block, incoming) &&
			sameFormatting(block.GetFormatting(), incoming.GetFormatting()) {
			return block
		}
	}
	return nil
}

func (m *Merge) setChecked(blockID string, checked bool) Applied {
	index := m.document.indexOf(m.current(blockID))
	if index >= 0 {
		next := proto.CloneOf(m.document.block(index))
		next.Checked = checked
		m.document.set(index, next)
	}
	return Applied{}
}

func (m *Merge) move(blockID, after string) Applied {
	id := m.current(blockID)
	anchor := m.current(after)
	index := m.document.indexOf(id)
	if index < 0 || anchor == id {
		return Applied{}
	}
	m.document.move(index, anchor)
	return Applied{}
}

func (m *Merge) delete(blockID string, base int32) Applied {
	id := m.current(blockID)
	index := m.document.indexOf(id)
	if index < 0 {
		return Applied{}
	}
	if !m.seen(id, base, m.document.block(index).GetRevision()) {
		return Applied{BlockID: id, Kind: notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_DELETE_IGNORED}
	}
	m.document.remove(index)
	delete(m.chains, id)
	return Applied{}
}

func (m *Merge) newID() string {
	taken := map[string]bool{}
	for _, block := range m.document.blocks {
		taken[block.GetId()] = true
	}
	for id := range m.document.tombstones {
		taken[id] = true
	}
	return unused(m.ids, taken)
}

func Replace(document *Document, title string, incoming []*notesv1.Block, keepIncomingMarks bool,
	ids func() string) error {
	stored := map[string]*notesv1.Block{}
	for _, block := range document.blocks {
		stored[block.GetId()] = block
	}
	taken := map[string]bool{}
	for id := range stored {
		taken[id] = true
	}
	for _, block := range incoming {
		taken[block.GetId()] = true
	}
	used := map[string]bool{}
	next := make([]*notesv1.Block, 0, len(incoming))
	for _, sent := range incoming {
		id := sent.GetId()
		if id == "" || used[id] {
			id = unused(ids, taken)
		}
		used[id] = true
		old := stored[id]
		block, err := content(sent)
		if err != nil {
			return err
		}
		block.Id = id
		if !keepIncomingMarks && sent.GetFormatting() == nil && old != nil {
			block = inheriting(old, block)
		}
		merged := proto.CloneOf(block)
		if old != nil && sameContent(old, block) {
			merged.Revision = old.GetRevision()
		} else {
			merged.Revision = document.nextRevision()
		}
		var marks *notesv1.Block
		switch {
		case old != nil && sameText(old, block):
			marks = old
		case keepIncomingMarks && old == nil:
			marks = sent
		}
		if marks != nil {
			merged.ConflictOfBlockId = marks.GetConflictOfBlockId()
			merged.ConflictAuthorUserId = marks.GetConflictAuthorUserId()
			merged.ConflictOfTitle = marks.GetConflictOfTitle()
		}
		linked := old
		if linked == nil && keepIncomingMarks {
			linked = sent
		}
		if linked != nil {
			merged.TaskId = linked.GetTaskId()
		}
		next = append(next, merged)
	}
	document.replaceAll(next)
	if document.Title() != title {
		document.retitle(title)
	}
	return nil
}

func Link(document *Document, blockID, taskID string) error {
	index := document.indexOf(blockID)
	if index < 0 {
		return ErrBlockNotFound
	}
	next := proto.CloneOf(document.block(index))
	next.TaskId = taskID
	document.set(index, next)
	return nil
}

func Identified(blocks []*notesv1.Block, ids func() string) []*notesv1.Block {
	taken := map[string]bool{}
	for _, block := range blocks {
		taken[block.GetId()] = true
	}
	used := map[string]bool{}
	result := make([]*notesv1.Block, 0, len(blocks))
	for _, block := range blocks {
		if block.GetId() == "" || used[block.GetId()] {
			id := unused(ids, taken)
			used[id] = true
			next := proto.CloneOf(block)
			next.Id = id
			result = append(result, next)
			continue
		}
		used[block.GetId()] = true
		result = append(result, block)
	}
	return result
}

func unused(ids func() string, taken map[string]bool) string {
	id := ids()
	for taken[id] {
		id = ids()
	}
	taken[id] = true
	return id
}

func inheriting(stored, incoming *notesv1.Block) *notesv1.Block {
	if stored.GetFormatting() == nil || stored.GetText() != incoming.GetText() {
		return incoming
	}
	next := proto.CloneOf(incoming)
	next.Formatting = stored.GetFormatting()
	return next
}

func content(block *notesv1.Block) (*notesv1.Block, error) {
	if _, known := notesv1.BlockType_name[int32(block.GetType())]; !known {
		return nil, ErrUnknownBlockType
	}
	out := &notesv1.Block{
		Type:     block.GetType(),
		Text:     block.GetText(),
		Checked:  block.GetChecked(),
		Level:    block.GetLevel(),
		ImageUrl: block.GetImageUrl(),
		Language: block.GetLanguage(),
	}
	if formatting := Clean(block.GetText(), block.GetFormatting()); len(formatting.GetMarks()) > 0 {
		out.Formatting = formatting
	}
	return out, nil
}

func sameText(left, right *notesv1.Block) bool {
	return left.GetText() == right.GetText() && left.GetImageUrl() == right.GetImageUrl()
}

func sameContent(left, right *notesv1.Block) bool {
	return sameText(left, right) &&
		left.GetType() == right.GetType() &&
		left.GetLevel() == right.GetLevel() &&
		left.GetLanguage() == right.GetLanguage() &&
		sameFormatting(left.GetFormatting(), right.GetFormatting())
}

func sameFormatting(left, right *notesv1.Formatting) bool {
	if left == nil {
		left = &notesv1.Formatting{}
	}
	if right == nil {
		right = &notesv1.Formatting{}
	}
	return proto.Equal(left, right)
}
