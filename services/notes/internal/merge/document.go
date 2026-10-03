package merge

import (
	"maps"
	"slices"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"google.golang.org/protobuf/proto"
)

const start = ""

type Document struct {
	title         string
	titleRevision int32
	sequence      int32
	blocks        []*notesv1.Block
	tombstones    map[string]string
}

func NewDocument(title string, titleRevision, sequence int32, blocks []*notesv1.Block,
	tombstones map[string]string) *Document {
	copied := maps.Clone(tombstones)
	if copied == nil {
		copied = map[string]string{}
	}
	return &Document{
		title:         title,
		titleRevision: titleRevision,
		sequence:      sequence,
		blocks:        slices.Clone(blocks),
		tombstones:    copied,
	}
}

func (d *Document) Title() string {
	return d.title
}

func (d *Document) TitleRevision() int32 {
	return d.titleRevision
}

func (d *Document) Sequence() int32 {
	return d.sequence
}

func (d *Document) Blocks() []*notesv1.Block {
	out := make([]*notesv1.Block, len(d.blocks))
	copy(out, d.blocks)
	return out
}

func (d *Document) Tombstones() map[string]string {
	return maps.Clone(d.tombstones)
}

func (d *Document) nextRevision() int32 {
	d.sequence++
	return d.sequence
}

func (d *Document) retitle(next string) {
	d.title = next
	d.titleRevision = d.nextRevision()
}

func (d *Document) indexOf(blockID string) int {
	for i, block := range d.blocks {
		if block.GetId() == blockID {
			return i
		}
	}
	return -1
}

func (d *Document) block(index int) *notesv1.Block {
	return d.blocks[index]
}

func (d *Document) set(index int, block *notesv1.Block) {
	d.blocks[index] = block
}

func (d *Document) insert(index int, block *notesv1.Block) {
	d.blocks = slices.Insert(d.blocks, index, block)
	delete(d.tombstones, block.GetId())
}

func (d *Document) remove(index int) {
	gone := d.blocks[index]
	d.blocks = slices.Delete(d.blocks, index, index+1)
	d.tombstones[gone.GetId()] = d.previousID(index)
	d.dropDanglingMarks()
}

func (d *Document) previousID(index int) string {
	if index == 0 {
		return start
	}
	return d.blocks[index-1].GetId()
}

func (d *Document) positionAfter(anchor string, fallback int) int {
	seen := map[string]bool{}
	current := anchor
	for current != start {
		if index := d.indexOf(current); index >= 0 {
			return index + 1
		}
		next, ok := d.tombstones[current]
		if !ok || seen[current] {
			return fallback
		}
		seen[current] = true
		current = next
	}
	return 0
}

func (d *Document) move(index int, anchor string) {
	moving := d.blocks[index]
	d.blocks = slices.Delete(d.blocks, index, index+1)
	origin := d.previousID(index)
	previous, had := d.tombstones[moving.GetId()]
	d.tombstones[moving.GetId()] = origin
	position := d.positionAfter(anchor, len(d.blocks))
	d.blocks = slices.Insert(d.blocks, position, moving)
	if had {
		d.tombstones[moving.GetId()] = previous
	} else {
		delete(d.tombstones, moving.GetId())
	}
}

func (d *Document) restoredPosition(blockID string) int {
	if after, ok := d.tombstones[blockID]; ok {
		return d.positionAfter(after, len(d.blocks))
	}
	return len(d.blocks)
}

func (d *Document) replaceAll(next []*notesv1.Block) {
	kept := map[string]bool{}
	for _, block := range next {
		kept[block.GetId()] = true
	}
	previous := start
	for _, block := range d.blocks {
		if !kept[block.GetId()] {
			d.tombstones[block.GetId()] = previous
		}
		previous = block.GetId()
	}
	for id := range kept {
		delete(d.tombstones, id)
	}
	d.blocks = slices.Clone(next)
	d.dropDanglingMarks()
}

func (d *Document) dropDanglingMarks() {
	present := map[string]bool{}
	for _, block := range d.blocks {
		present[block.GetId()] = true
	}
	for i, block := range d.blocks {
		if block.GetConflictOfBlockId() == "" || present[block.GetConflictOfBlockId()] {
			continue
		}
		cleared := proto.CloneOf(block)
		cleared.ConflictOfBlockId = ""
		cleared.ConflictAuthorUserId = ""
		d.blocks[i] = cleared
	}
}
