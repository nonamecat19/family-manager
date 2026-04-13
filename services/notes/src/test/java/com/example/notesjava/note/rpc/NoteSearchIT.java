package com.example.notesjava.note.rpc;

import com.example.notesjava.support.RpcIntegrationTest;
import com.nnc.familymanager.notes.v1.AddCommentRequest;
import com.nnc.familymanager.notes.v1.DeleteNoteRequest;
import com.nnc.familymanager.notes.v1.Note;
import com.nnc.familymanager.notes.v1.SearchHit;
import com.nnc.familymanager.notes.v1.SearchRequest;
import com.nnc.familymanager.notes.v1.SearchResponse;
import com.nnc.familymanager.notes.v1.SharePermission;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

class NoteSearchIT extends RpcIntegrationTest {

    private SearchResponse search(String query, int limit) {
        return call("Search", SearchRequest.newBuilder().setQuery(query).setLimit(limit));
    }

    private List<String> found(String query) {
        return search(query, 50).getHitsList().stream().map(SearchHit::getNoteId).toList();
    }

    private String note(String title, String body) {
        return createNote(title, "", paragraph("b1", body)).getId();
    }

    @Test
    void apostrophesAndTheLettersIAndYiDoNotMatter() {
        String mint = note("Чай", "м’ята і чебрець");
        String travel = note("Поїздка", "квитки");

        for (String query : List.of("м'ята", "мʼята", "мята", "М’ЯТА")) {
            assertThat(found(query)).as(query).containsExactly(mint);
        }
        assertThat(found("поізд")).containsExactly(travel);
        assertThat(found("поїзд")).containsExactly(travel);
    }

    @Test
    void wordFormsAndTyposStillFindTheNote() {
        String shopping = note("Покупки", "купити молоко та сир");
        note("Інше", "пофарбувати паркан");

        assertThat(found("молока")).containsExactly(shopping);
        assertThat(found("молко")).containsExactly(shopping);
        assertThat(found("молоко сир")).containsExactly(shopping);
        assertThat(found("молоко паркан")).isEmpty();
        assertThat(found("100%")).isEmpty();
        assertThat(found("'")).isEmpty();
    }

    @Test
    void commentsAreSearchedAndTitleMatchesComeFirstThenRecentOnes() {
        String titled = note("Паспорт", "нічого");
        String older = note("Документи", "паспорт у шухляді");
        String newer = note("Справи", "порожньо");
        call("AddComment", AddCommentRequest.newBuilder().setNoteId(newer).setBody("не забудь паспорт"));
        jdbc.update("UPDATE notes SET updated_at = now() - INTERVAL '2 days' WHERE id = ?", Long.valueOf(titled));
        jdbc.update("UPDATE notes SET updated_at = now() - INTERVAL '1 day' WHERE id = ?", Long.valueOf(older));

        assertThat(found("паспорт")).containsExactly(titled, newer, older);
        assertThat(search("паспорт", 1).getHitsList()).extracting(SearchHit::getNoteId).containsExactly(titled);
    }

    @Test
    void attachedFileNamesAreSearchedOnceConfirmed() {
        String id = note("Гарантія", "холодильник");
        jdbc.update("INSERT INTO note_attachments (family_id, note_id, uploaded_by_user_id, file_name, content_type,"
                        + " size_bytes, object_key) VALUES (?, ?, ?, 'квитанція.pdf', 'application/pdf', 1, 'k')",
                family, Long.valueOf(id), UUID.fromString(OWNER));
        assertThat(found("квитанція")).isEmpty();

        jdbc.update("UPDATE note_attachments SET confirmed_at = now() WHERE note_id = ?", Long.valueOf(id));

        assertThat(found("квитанція")).containsExactly(id);
    }

    @Test
    void onlyNotesTheCallerCanSeeAreReturned() {
        String secret = note("Секретний подарунок", "велосипед");
        String shared = note("Список", "велосипедний насос");
        String binned = note("Старе", "велосипед продано");
        share(shared, OTHER, SharePermission.SHARE_PERMISSION_VIEW);
        call("DeleteNote", DeleteNoteRequest.newBuilder().setNoteId(binned));

        assertThat(found("велосипед")).containsExactlyInAnyOrder(secret, shared);
        actAs(OTHER);
        assertThat(found("велосипед")).containsExactly(shared);
        family = UUID.randomUUID();
        actAs(OWNER);
        assertThat(found("велосипед")).isEmpty();
    }

    @Test
    void anEditIsSearchableAtOnce() {
        Note note = createNote("Рецепт", "", paragraph("b1", "борщ"));

        jdbc.update("UPDATE notes SET content = 'вареники' WHERE id = ?", Long.valueOf(note.getId()));

        assertThat(found("борщ")).isEmpty();
        assertThat(found("вареники")).containsExactly(note.getId());
    }

    @Test
    void fiveThousandNotesAreSearchedWithinTheBudget() {
        jdbc.update("INSERT INTO notes (title, content, status, priority, version, created_at, updated_at, family_id,"
                        + " owner_user_id) SELECT 'Нотатка ' || n, (SELECT string_agg((ARRAY['молоко', 'квитки',"
                        + " 'школа', 'ремонт', 'відпустка', 'лікар', 'садок', 'рахунок', 'подарунок', 'машина'])"
                        + "[1 + (n + w * w) % 10] || ' ' || substr(md5(n::text || w::text), 1, 7), ' ')"
                        + " FROM generate_series(1, 40) w), 'ACTIVE', 'NORMAL', 0, now(), now(), ?, ?"
                        + " FROM generate_series(1, 5000) n",
                family, UUID.fromString(OWNER));
        String wanted = note("Ключі", "запасні ключі у сусідки");
        jdbc.execute("ANALYZE note_search");
        jdbc.execute("ANALYZE notes");

        for (String query : List.of("сусідка", "відпустка", "ключі")) {
            int best = IntStream.range(0, 3).map(i -> search(query, 20).getElapsedMs()).min().orElseThrow();
            assertThat(best).as(query).isLessThan(300);
        }
        assertThat(found("сусідка")).containsExactly(wanted);
    }
}
