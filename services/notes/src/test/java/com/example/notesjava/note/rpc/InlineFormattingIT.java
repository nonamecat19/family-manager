package com.example.notesjava.note.rpc;

import com.example.notesjava.support.RpcIntegrationTest;
import com.nnc.familymanager.notes.v1.ApplyNoteOpsRequest;
import com.nnc.familymanager.notes.v1.ApplyNoteOpsResponse;
import com.nnc.familymanager.notes.v1.Block;
import com.nnc.familymanager.notes.v1.Formatting;
import com.nnc.familymanager.notes.v1.Mark;
import com.nnc.familymanager.notes.v1.MarkType;
import com.nnc.familymanager.notes.v1.Note;
import com.nnc.familymanager.notes.v1.NoteOp;
import com.nnc.familymanager.notes.v1.UpdateBlockOp;
import com.nnc.familymanager.notes.v1.UpdateNoteRequest;
import com.nnc.familymanager.notes.v1.UpdateNoteResponse;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class InlineFormattingIT extends RpcIntegrationTest {

    private static Mark mark(MarkType type, int start, int end) {
        return Mark.newBuilder().setType(type).setStart(start).setEnd(end).build();
    }

    private static Mark link(String url) {
        return Mark.newBuilder().setType(MarkType.MARK_TYPE_LINK).setStart(0).setEnd(4).setUrl(url).build();
    }

    private static Block formatted(String id, String text, Mark... marks) {
        return paragraph(id, text).toBuilder()
                .setFormatting(Formatting.newBuilder().addAllMarks(List.of(marks)))
                .build();
    }

    private Note update(Note note, Block... blocks) {
        UpdateNoteResponse response = call("UpdateNote", UpdateNoteRequest.newBuilder()
                .setNoteId(note.getId())
                .setExpectedVersion(note.getVersion())
                .addAllBlocks(List.of(blocks)));
        return response.getNote();
    }

    private ApplyNoteOpsResponse edit(Note note, Block base, Block next) {
        return call("ApplyNoteOps", ApplyNoteOpsRequest.newBuilder()
                .setNoteId(note.getId())
                .addOps(NoteOp.newBuilder().setOpId(UUID.randomUUID().toString())
                        .setUpdateBlock(UpdateBlockOp.newBuilder().setBlock(next)
                                .setBaseRevision(base.getRevision()))));
    }

    @Test
    void marksAreStoredOnlyInRangeAndWithSafeLinks() {
        Note note = createNote("formatting", "", formatted("b1", "see 🙂 here",
                mark(MarkType.MARK_TYPE_BOLD, 5, 99),
                mark(MarkType.MARK_TYPE_ITALIC, 3, 3),
                mark(MarkType.MARK_TYPE_UNSPECIFIED, 0, 2),
                link("https://example.test/шлях"),
                link("HTTP://example.test"),
                link("mailto:a@example.test"),
                link("tel:+380000000000"),
                link("javascript:alert(1)"),
                link("data:text/html,x"),
                link(" https://example.test"),
                link("https://a b")));

        List<Mark> stored = get(note.getId()).getBlocks(0).getFormatting().getMarksList();

        assertThat(stored).filteredOn(m -> m.getType() == MarkType.MARK_TYPE_LINK).extracting(Mark::getUrl)
                .containsExactlyInAnyOrder("https://example.test/шлях", "HTTP://example.test",
                        "mailto:a@example.test", "tel:+380000000000");
        assertThat(stored).filteredOn(m -> m.getType() != MarkType.MARK_TYPE_LINK)
                .containsExactly(mark(MarkType.MARK_TYPE_BOLD, 4, 11));
    }

    @Test
    void anOldClientSavingUnchangedTextKeepsTheMarks() {
        Mark bold = mark(MarkType.MARK_TYPE_BOLD, 0, 4);
        Note note = createNote("kept", "", formatted("b1", "milk and eggs", bold), paragraph("b2", "bread"));

        Note saved = update(note, paragraph("b1", "milk and eggs"), paragraph("b2", "rye bread"));
        assertThat(saved.getBlocks(0).getFormatting().getMarksList()).containsExactly(bold);
        assertThat(saved.getBlocks(0).getRevision()).isEqualTo(note.getBlocks(0).getRevision());

        Block current = saved.getBlocks(0);
        ApplyNoteOpsResponse retyped = edit(note, current,
                paragraph("b1", "milk and eggs").toBuilder()
                        .setType(com.nnc.familymanager.notes.v1.BlockType.BLOCK_TYPE_BULLET).build());
        assertThat(retyped.getNote().getBlocks(0).getFormatting().getMarksList()).containsExactly(bold);

        ApplyNoteOpsResponse changed = edit(note, retyped.getNote().getBlocks(0), paragraph("b1", "oat milk"));
        assertThat(changed.getNote().getBlocks(0).hasFormatting()).isFalse();
    }

    @Test
    void anEmptyFormattingRemovesTheMarksAndAFormattingOnlyEditIsKept() {
        Note note = createNote("cleared", "", paragraph("b1", "milk"));
        Block plain = note.getBlocks(0);

        Block bolded = edit(note, plain, formatted("b1", "milk", mark(MarkType.MARK_TYPE_BOLD, 0, 4)))
                .getNote().getBlocks(0);
        assertThat(bolded.getFormatting().getMarksCount()).isEqualTo(1);
        assertThat(bolded.getRevision()).isGreaterThan(plain.getRevision());

        Block cleared = edit(note, bolded, formatted("b1", "milk")).getNote().getBlocks(0);
        assertThat(cleared.hasFormatting()).isFalse();
    }
}
