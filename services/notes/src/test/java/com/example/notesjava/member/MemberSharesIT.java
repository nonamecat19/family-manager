package com.example.notesjava.member;

import com.example.notesjava.common.connect.ConnectCode;
import com.example.notesjava.common.connect.ConnectException;
import com.example.notesjava.support.RpcIntegrationTest;
import com.nnc.familymanager.notes.v1.GetNoteRequest;
import com.nnc.familymanager.notes.v1.Note;
import com.nnc.familymanager.notes.v1.ShareNoteRequest;
import com.nnc.familymanager.notes.v1.ShareNotebookRequest;
import com.nnc.familymanager.notes.v1.SharePermission;
import com.nnc.familymanager.notes.v1.ShareSubject;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

class MemberSharesIT extends RpcIntegrationTest {

    private static final UUID OTHER_ID = UUID.fromString(OTHER);
    private static final UUID THIRD_ID = UUID.fromString(THIRD);

    @Autowired
    private MemberProjection projection;

    @Test
    void removalDropsMemberSharesAndRejoiningDoesNotBringThemBack() {
        projection.handle(MemberProjection.JOINED, MemberPayloads.joined(family, OTHER_ID, 2));
        Note note = createNote("plans");
        String notebook = createNotebook("trips");
        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_EDIT);
        shareNotebook(notebook, OTHER);
        share(note.getId(), THIRD, SharePermission.SHARE_PERMISSION_VIEW);
        assertThat(memberShares(OTHER_ID)).isEqualTo(2);

        projection.handle(MemberProjection.REMOVED, MemberPayloads.removed(family, OTHER_ID, 3));

        assertThat(memberShares(OTHER_ID)).isZero();
        assertThat(memberShares(THIRD_ID)).isEqualTo(1);

        projection.handle(MemberProjection.JOINED, MemberPayloads.joined(family, OTHER_ID, 4));

        assertThat(memberShares(OTHER_ID)).isZero();
        actAs(OTHER);
        refused(ConnectCode.NOT_FOUND, "GetNote", GetNoteRequest.newBuilder().setNoteId(note.getId()));
    }

    @Test
    void removalLeavesFamilySharesAlone() {
        Note note = createNote("groceries");
        call("ShareNote", ShareNoteRequest.newBuilder().setNoteId(note.getId())
                .setSubject(ShareSubject.SHARE_SUBJECT_FAMILY).setPermission(SharePermission.SHARE_PERMISSION_VIEW));

        projection.handle(MemberProjection.REMOVED, MemberPayloads.removed(family, OTHER_ID, 3));

        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM shares WHERE family_id = ? AND subject = 2",
                Integer.class, family)).isEqualTo(1);
    }

    @Test
    void sharingWithARemovedMemberIsRefused() {
        Note note = createNote("secret");
        String notebook = createNotebook("private");
        projection.handle(MemberProjection.JOINED, MemberPayloads.joined(family, OTHER_ID, 2));
        projection.handle(MemberProjection.REMOVED, MemberPayloads.removed(family, OTHER_ID, 3));

        assertNotInFamily(() -> share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_VIEW));
        assertNotInFamily(() -> shareNotebook(notebook, OTHER));
        assertThat(memberShares(OTHER_ID)).isZero();

        projection.handle(MemberProjection.JOINED, MemberPayloads.joined(family, OTHER_ID, 4));

        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_VIEW);
        shareNotebook(notebook, OTHER);
        assertThat(memberShares(OTHER_ID)).isEqualTo(2);
    }

    @Test
    void aRemovalInAnotherFamilyDoesNotBlockSharingHere() {
        Note note = createNote("shared");
        projection.handle(MemberProjection.REMOVED, MemberPayloads.removed(UUID.randomUUID(), OTHER_ID, 3));

        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_VIEW);

        assertThat(memberShares(OTHER_ID)).isEqualTo(1);
    }

    @Test
    void aLateRemovalStillDropsSharesGrantedBeforeIt() {
        Note note = createNote("before");
        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_VIEW);
        Instant removedAt = Instant.now().plusSeconds(1);
        projection.handle(MemberProjection.JOINED, MemberPayloads.joined(family, OTHER_ID, 4));

        projection.handle(MemberProjection.REMOVED, MemberPayloads.removed(family, OTHER_ID, 3, removedAt));

        assertThat(memberShares(OTHER_ID)).isZero();
    }

    @Test
    void aLateRemovalKeepsSharesGrantedAfterRejoining() {
        Instant removedAt = Instant.now().minus(Duration.ofMinutes(1));
        projection.handle(MemberProjection.JOINED, MemberPayloads.joined(family, OTHER_ID, 4));
        Note note = createNote("after");
        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_VIEW);

        projection.handle(MemberProjection.REMOVED, MemberPayloads.removed(family, OTHER_ID, 3, removedAt));

        assertThat(memberShares(OTHER_ID)).isEqualTo(1);
    }

    private void shareNotebook(String notebookId, String member) {
        call("ShareNotebook", ShareNotebookRequest.newBuilder()
                .setNotebookId(notebookId)
                .setSubject(ShareSubject.SHARE_SUBJECT_MEMBER)
                .setMemberUserId(member)
                .setPermission(SharePermission.SHARE_PERMISSION_VIEW));
    }

    private int memberShares(UUID member) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM shares WHERE family_id = ? AND member_user_id = ?",
                Integer.class, family, member);
    }

    private static void assertNotInFamily(Runnable action) {
        ConnectException thrown = catchThrowableOfType(ConnectException.class, action::run);
        assertThat(thrown).isNotNull();
        assertThat(thrown.code()).isEqualTo(ConnectCode.FAILED_PRECONDITION);
        assertThat(thrown.reason()).isEqualTo("member_not_in_family");
    }
}
