package com.example.notesjava.note.rpc;

import com.example.notesjava.common.connect.ConnectException;
import com.example.notesjava.common.error.ErrorReasons;
import com.example.notesjava.common.connect.ConnectService;
import com.example.notesjava.common.security.Caller;
import com.example.notesjava.common.security.CallerContext;
import com.example.notesjava.events.NoteEvents;
import com.example.notesjava.group.domain.Group;
import com.example.notesjava.group.repository.GroupRepository;
import com.example.notesjava.group.service.HomeNotebook;
import com.example.notesjava.note.domain.Note;
import com.example.notesjava.note.domain.NoteActivity;
import com.example.notesjava.note.domain.NoteComment;
import com.example.notesjava.note.merge.NoteDocument;
import com.example.notesjava.note.merge.NoteMerge;
import com.example.notesjava.note.service.NoteChanges;
import com.example.notesjava.note.service.NoteDocuments;
import com.example.notesjava.note.repository.NoteActivityRepository;
import com.example.notesjava.note.repository.NoteCommentRepository;
import com.example.notesjava.note.repository.NoteRepository;
import com.example.notesjava.note.service.NoteSearch;
import com.example.notesjava.note.service.NoteStars;
import com.example.notesjava.note.service.NoteTrash;
import com.example.notesjava.note.service.NoteVersions;
import com.example.notesjava.attachment.AttachmentRules;
import com.example.notesjava.attachment.AttachmentStore;
import com.example.notesjava.attachment.Attachments;
import com.example.notesjava.image.ImageUpload;
import com.example.notesjava.share.domain.Share;
import com.example.notesjava.share.repository.AccessSpecifications;
import com.example.notesjava.share.service.AccessService;
import com.example.notesjava.share.service.NoteAccess;
import com.example.notesjava.share.service.NotebookAccess;
import com.example.notesjava.share.service.ShareService;
import com.nnc.familymanager.notes.v1.ActivityKind;
import com.nnc.familymanager.notes.v1.AddCommentRequest;
import com.nnc.familymanager.notes.v1.AddCommentResponse;
import com.nnc.familymanager.notes.v1.ApplyNoteOpsRequest;
import com.nnc.familymanager.notes.v1.ApplyNoteOpsResponse;
import com.nnc.familymanager.notes.v1.NoteConflict;
import com.nnc.familymanager.notes.v1.NoteConflictKind;
import com.nnc.familymanager.notes.v1.NoteOp;
import com.nnc.familymanager.notes.v1.ArchiveNoteRequest;
import com.nnc.familymanager.notes.v1.ConfirmAttachmentUploadRequest;
import com.nnc.familymanager.notes.v1.ConfirmAttachmentUploadResponse;
import com.nnc.familymanager.notes.v1.CreateAttachmentUploadRequest;
import com.nnc.familymanager.notes.v1.CreateAttachmentUploadResponse;
import com.nnc.familymanager.notes.v1.GetAttachmentUrlRequest;
import com.nnc.familymanager.notes.v1.GetAttachmentUrlResponse;
import com.nnc.familymanager.notes.v1.ListAttachmentsRequest;
import com.nnc.familymanager.notes.v1.ListAttachmentsResponse;
import com.nnc.familymanager.notes.v1.ArchiveNoteResponse;
import com.nnc.familymanager.notes.v1.Block;
import com.nnc.familymanager.notes.v1.BlockType;
import com.nnc.familymanager.notes.v1.CreateNoteRequest;
import com.nnc.familymanager.notes.v1.CreateNoteResponse;
import com.nnc.familymanager.notes.v1.CreateNotebookRequest;
import com.nnc.familymanager.notes.v1.CreateNotebookResponse;
import com.nnc.familymanager.notes.v1.DeleteNoteRequest;
import com.nnc.familymanager.notes.v1.DeleteNoteResponse;
import com.nnc.familymanager.notes.v1.DeleteNotebookRequest;
import com.nnc.familymanager.notes.v1.DeleteNotebookResponse;
import com.nnc.familymanager.notes.v1.GetNoteRequest;
import com.nnc.familymanager.notes.v1.GetNoteResponse;
import com.nnc.familymanager.notes.v1.LinkBlockTaskRequest;
import com.nnc.familymanager.notes.v1.LinkBlockTaskResponse;
import com.nnc.familymanager.notes.v1.ListActivityRequest;
import com.nnc.familymanager.notes.v1.ListActivityResponse;
import com.nnc.familymanager.notes.v1.ListCommentsRequest;
import com.nnc.familymanager.notes.v1.ListCommentsResponse;
import com.nnc.familymanager.notes.v1.GetNoteVersionRequest;
import com.nnc.familymanager.notes.v1.GetNoteVersionResponse;
import com.nnc.familymanager.notes.v1.ListNoteVersionsRequest;
import com.nnc.familymanager.notes.v1.ListNoteVersionsResponse;
import com.nnc.familymanager.notes.v1.RestoreNoteVersionRequest;
import com.nnc.familymanager.notes.v1.RestoreNoteVersionResponse;
import com.nnc.familymanager.notes.v1.ListNoteChangesRequest;
import com.nnc.familymanager.notes.v1.ListNoteChangesResponse;
import com.nnc.familymanager.notes.v1.ListNotebooksRequest;
import com.nnc.familymanager.notes.v1.ListNotebooksResponse;
import com.nnc.familymanager.notes.v1.ListNotesRequest;
import com.nnc.familymanager.notes.v1.ListNotesResponse;
import com.nnc.familymanager.notes.v1.ListSharedWithMeRequest;
import com.nnc.familymanager.notes.v1.ListSharedWithMeResponse;
import com.nnc.familymanager.notes.v1.ListSharesRequest;
import com.nnc.familymanager.notes.v1.ListSharesResponse;
import com.nnc.familymanager.notes.v1.MoveNoteRequest;
import com.nnc.familymanager.notes.v1.MoveNoteResponse;
import com.nnc.familymanager.notes.v1.PurgeNoteRequest;
import com.nnc.familymanager.notes.v1.PurgeNoteResponse;
import com.nnc.familymanager.notes.v1.RestoreNoteRequest;
import com.nnc.familymanager.notes.v1.RestoreNoteResponse;
import com.nnc.familymanager.notes.v1.ResolveCommentRequest;
import com.nnc.familymanager.notes.v1.ResolveCommentResponse;
import com.nnc.familymanager.notes.v1.SearchFacet;
import com.nnc.familymanager.notes.v1.SearchHit;
import com.nnc.familymanager.notes.v1.SearchRequest;
import com.nnc.familymanager.notes.v1.SearchResponse;
import com.nnc.familymanager.notes.v1.ShareNoteRequest;
import com.nnc.familymanager.notes.v1.ShareNoteResponse;
import com.nnc.familymanager.notes.v1.ShareNotebookRequest;
import com.nnc.familymanager.notes.v1.ShareNotebookResponse;
import com.nnc.familymanager.notes.v1.SharePermission;
import com.nnc.familymanager.notes.v1.ShareSubject;
import com.nnc.familymanager.notes.v1.ToggleStarRequest;
import com.nnc.familymanager.notes.v1.ToggleStarResponse;
import com.nnc.familymanager.notes.v1.UnshareRequest;
import com.nnc.familymanager.notes.v1.UnshareResponse;
import com.nnc.familymanager.notes.v1.UpdateNoteRequest;
import com.nnc.familymanager.notes.v1.UpdateNoteResponse;
import com.nnc.familymanager.notes.v1.UpdateNotebookRequest;
import com.nnc.familymanager.notes.v1.UpdateNotebookResponse;
import com.nnc.familymanager.notes.v1.UploadNoteImageRequest;
import com.nnc.familymanager.notes.v1.UploadNoteImageResponse;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import jakarta.persistence.criteria.Predicate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.DateTimeException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;

@Service
public class NotesRpcService extends ConnectService {

    private static final int DEFAULT_PAGE_SIZE = 50;
    private static final int MAX_CLIENT_ID_LENGTH = 200;
    private static final int MAX_OPERATIONS = 500;
    private static final int MAX_OPERATION_ID_LENGTH = 100;
    private static final int MAX_TITLE_CODE_POINTS = 255;
    private static final int MAX_PAGE_SIZE = 200;
    private static final int DEFAULT_CHANGES = 100;
    private static final int DEFAULT_SEARCH_LIMIT = 20;
    private static final int DEFAULT_ACTIVITY_LIMIT = 50;
    private static final int MAX_ACTIVITY_LIMIT = 200;
    private static final int MAX_COMMENT_CODE_POINTS = 100_000;

    private final NoteRepository notes;
    private final GroupRepository groups;
    private final NoteCommentRepository comments;
    private final NoteActivityRepository activity;
    private final AccessService access;
    private final ShareService sharing;
    private final NoteTrash trash;
    private final NoteVersions versions;
    private final NoteStars stars;
    private final HomeNotebook home;
    private final NoteDocuments documents;
    private final NoteChanges changes;
    private final NoteSearch searching;
    private final NoteEvents events;
    private final Attachments attachments;
    private final CallerContext callers;
    private final TransactionTemplate write;
    private final TransactionTemplate read;

    public NotesRpcService(NoteRepository notes, GroupRepository groups, NoteCommentRepository comments,
                           NoteActivityRepository activity, AccessService access, ShareService sharing, NoteTrash trash, NoteVersions versions, NoteStars stars, HomeNotebook home, NoteDocuments documents,
                           NoteChanges changes, NoteSearch searching, NoteEvents events,
                           Attachments attachments, CallerContext callers,
                           PlatformTransactionManager transactions) {
        this.notes = notes;
        this.groups = groups;
        this.comments = comments;
        this.activity = activity;
        this.access = access;
        this.sharing = sharing;
        this.trash = trash;
        this.versions = versions;
        this.stars = stars;
        this.home = home;
        this.documents = documents;
        this.changes = changes;
        this.searching = searching;
        this.events = events;
        this.attachments = attachments;
        this.callers = callers;
        this.write = new TransactionTemplate(transactions);
        this.read = new TransactionTemplate(transactions);
        this.read.setReadOnly(true);

        com.example.notesjava.common.connect.UnaryHandler<ListNotebooksRequest, ListNotebooksResponse> listNotebooks =
                inTransaction(read, this::listNotebooks);
        register("ListNotebooks", ListNotebooksRequest.getDefaultInstance(), request -> {
            ensureHome(request.getLocale());
            return listNotebooks.handle(request);
        });
        register("CreateNotebook", CreateNotebookRequest.getDefaultInstance(), inTransaction(write, this::createNotebook));
        register("UpdateNotebook", UpdateNotebookRequest.getDefaultInstance(), inTransaction(write, this::updateNotebook));
        register("DeleteNotebook", DeleteNotebookRequest.getDefaultInstance(), inTransaction(write, this::deleteNotebook));

        register("ListNotes", ListNotesRequest.getDefaultInstance(), inTransaction(read, this::listNotes));
        com.example.notesjava.common.connect.UnaryHandler<ListNoteChangesRequest, ListNoteChangesResponse> listChanges =
                inTransaction(read, this::listNoteChanges);
        register("ListNoteChanges", ListNoteChangesRequest.getDefaultInstance(), request -> {
            ensureHome(request.getLocale());
            return listChanges.handle(request);
        });
        register("GetNote", GetNoteRequest.getDefaultInstance(), inTransaction(read, this::getNote));
        register("CreateNote", CreateNoteRequest.getDefaultInstance(), inTransaction(write, this::createNote));
        register("UpdateNote", UpdateNoteRequest.getDefaultInstance(), inTransaction(write, this::updateNote));
        register("ApplyNoteOps", ApplyNoteOpsRequest.getDefaultInstance(),
                inTransaction(write, this::applyNoteOps));
        register("LinkBlockTask", LinkBlockTaskRequest.getDefaultInstance(), inTransaction(write, this::linkBlockTask));
        register("MoveNote", MoveNoteRequest.getDefaultInstance(), inTransaction(write, this::moveNote));
        register("ToggleStar", ToggleStarRequest.getDefaultInstance(), inTransaction(write, this::toggleStar));
        register("ArchiveNote", ArchiveNoteRequest.getDefaultInstance(), inTransaction(write, this::archiveNote));
        register("DeleteNote", DeleteNoteRequest.getDefaultInstance(), inTransaction(write, this::deleteNote));
        register("RestoreNote", RestoreNoteRequest.getDefaultInstance(), inTransaction(write, this::restoreNote));
        register("PurgeNote", PurgeNoteRequest.getDefaultInstance(), inTransaction(write, this::purgeNote));
        register("ListNoteVersions", ListNoteVersionsRequest.getDefaultInstance(),
                inTransaction(read, this::listNoteVersions));
        register("GetNoteVersion", GetNoteVersionRequest.getDefaultInstance(),
                inTransaction(read, this::getNoteVersion));
        register("RestoreNoteVersion", RestoreNoteVersionRequest.getDefaultInstance(),
                inTransaction(write, this::restoreNoteVersion));
        register("Search", SearchRequest.getDefaultInstance(), inTransaction(read, this::search));
        register("UploadNoteImage", UploadNoteImageRequest.getDefaultInstance(),
                inTransaction(write, this::uploadNoteImage));
        register("CreateAttachmentUpload", CreateAttachmentUploadRequest.getDefaultInstance(),
                inTransaction(write, this::createAttachmentUpload));
        register("ConfirmAttachmentUpload", ConfirmAttachmentUploadRequest.getDefaultInstance(),
                this::confirmAttachmentUpload);
        register("ListAttachments", ListAttachmentsRequest.getDefaultInstance(),
                inTransaction(read, this::listAttachments));
        register("GetAttachmentUrl", GetAttachmentUrlRequest.getDefaultInstance(),
                inTransaction(read, this::getAttachmentUrl));

        register("ShareNote", ShareNoteRequest.getDefaultInstance(), inTransaction(write, this::shareNote));
        register("ShareNotebook", ShareNotebookRequest.getDefaultInstance(),
                inTransaction(write, this::shareNotebook));
        register("Unshare", UnshareRequest.getDefaultInstance(), inTransaction(write, this::unshare));
        register("ListShares", ListSharesRequest.getDefaultInstance(), inTransaction(read, this::listShares));
        register("ListSharedWithMe", ListSharedWithMeRequest.getDefaultInstance(),
                inTransaction(read, this::listSharedWithMe));

        register("AddComment", AddCommentRequest.getDefaultInstance(), inTransaction(write, this::addComment));
        register("ListComments", ListCommentsRequest.getDefaultInstance(), inTransaction(read, this::listComments));
        register("ResolveComment", ResolveCommentRequest.getDefaultInstance(), inTransaction(write, this::resolveComment));
        register("ListActivity", ListActivityRequest.getDefaultInstance(), inTransaction(read, this::listActivity));
    }

    @Override
    public String serviceName() {
        return "notes.v1.NotesService";
    }

    // Handlers are dispatched through method references, which never pass through Spring's
    // transactional proxy, so each one is wrapped here instead of annotated.
    private static <I extends com.google.protobuf.Message, O extends com.google.protobuf.Message>
    com.example.notesjava.common.connect.UnaryHandler<I, O> inTransaction(
            TransactionTemplate template, com.example.notesjava.common.connect.UnaryHandler<I, O> handler) {
        return request -> template.execute(status -> handler.handle(request));
    }

    private void ensureHome(String requestedLocale) {
        Caller caller = callers.require();
        UUID userId = userId(caller);
        if (userId != null) {
            String locale = HomeNotebook.locale(callers.locale(), requestedLocale);
            write.executeWithoutResult(status -> home.ensure(caller.familyId(), userId, locale));
        }
    }

    ListNotebooksResponse listNotebooks(ListNotebooksRequest request) {
        Viewer viewer = viewer();
        ListNotebooksResponse.Builder response = ListNotebooksResponse.newBuilder();

        for (Group group : groups.findAll(AccessSpecifications.visibleNotebooks(viewer.familyId(), viewer.userId()))) {
            response.addNotebooks(NotesMapper.toProto(group, noteCount(viewer, group)));
        }
        return response.build();
    }

    CreateNotebookResponse createNotebook(CreateNotebookRequest request) {
        Caller caller = callers.require();
        String name = request.getName().trim();
        if (name.isEmpty()) {
            throw ConnectException.invalidArgument("name is required").because(ErrorReasons.NAME_REQUIRED);
        }

        Group group = Group.of(caller.familyId(), name);
        group.owner(userId(caller));
        Group saved = groups.save(group);
        return CreateNotebookResponse.newBuilder()
                .setNotebook(NotesMapper.toProto(saved, 0))
                .build();
    }

    UpdateNotebookResponse updateNotebook(UpdateNotebookRequest request) {
        Viewer viewer = viewer();
        Group group = managedNotebook(request.getNotebookId(), viewer);

        String name = request.getName().trim();
        if (name.isEmpty()) {
            throw ConnectException.invalidArgument("name is required").because(ErrorReasons.NAME_REQUIRED);
        }
        group.rename(name, group.getColor());

        return UpdateNotebookResponse.newBuilder()
                .setNotebook(NotesMapper.toProto(group, noteCount(viewer, group)))
                .build();
    }

    DeleteNotebookResponse deleteNotebook(DeleteNotebookRequest request) {
        Viewer viewer = viewer();
        Group group = managedNotebook(request.getNotebookId(), viewer);

        notes.clearGroup(group.getId(), viewer.familyId());
        groups.delete(group);
        return DeleteNotebookResponse.getDefaultInstance();
    }

    ListNotesResponse listNotes(ListNotesRequest request) {
        Viewer viewer = viewer();

        int pageSize = pageSize(request.getPageSize());
        Long notebookId = request.getNotebookId().isBlank() ? null : id(request.getNotebookId(), "notebook_id");

        boolean trashed = request.getTrashedOnly();
        Specification<Note> spec = (trashed
                ? AccessSpecifications.trashedNotes(viewer.familyId(), viewer.userId(), NoteTrash.cutoff())
                : AccessSpecifications.visibleNotes(viewer.familyId(), viewer.userId()))
                .and(filter(viewer.familyId(), notebookId,
                        trashed || request.getIncludeArchived(), !trashed && request.getArchivedOnly()));
        if (request.getStarredOnly()) {
            spec = spec.and(AccessSpecifications.starredBy(viewer.userId()));
        }
        if (request.getInboxOnly()) {
            spec = spec.and(AccessSpecifications.inbox(viewer.userId()));
        }
        if (request.getSharedOnly() && !trashed) {
            spec = spec.and(AccessSpecifications.sharedWithMe(viewer.familyId(), viewer.userId()));
        }

        if (!request.getPageToken().isEmpty()) {
            try {
                spec = spec.and(NoteCursor.decode(request.getPageToken(), request.getSort()).predicate());
            } catch (IllegalArgumentException ex) {
                throw ConnectException.invalidArgument("page_token is not valid");
            }
        }

        Specification<Note> query = spec;
        List<Note> fetched = notes.findBy(query,
                q -> q.sortBy(NoteCursor.orderBy(request.getSort())).limit(pageSize + 1).all());
        boolean more = fetched.size() > pageSize;
        List<Note> page = more ? fetched.subList(0, pageSize) : fetched;

        ListNotesResponse.Builder response = ListNotesResponse.newBuilder();
        response.addAllNotes(toProto(viewer, page));
        if (more) {
            response.setNextPageToken(NoteCursor.after(request.getSort(), page.get(page.size() - 1)).encode());
        }
        return response.build();
    }

    ListNoteChangesResponse listNoteChanges(ListNoteChangesRequest request) {
        Caller caller = callers.require();
        Viewer viewer = viewer(caller);
        UUID userId = requireUserId(caller);
        Instant now = Instant.now();
        ChangeCursor cursor = request.getCursor().isEmpty()
                ? ChangeCursor.start(viewer.familyId(), userId, changes.latest(viewer.familyId()), now)
                : resumed(request.getCursor(), viewer.familyId(), userId, now);

        int limit = request.getPageSize() > 0 ? Math.min(request.getPageSize(), MAX_PAGE_SIZE) : DEFAULT_CHANGES;
        List<NoteChanges.Change> fetched = changes.since(
                viewer.familyId(), userId, cursor.after(), cursor.caughtUp(), limit + 1);
        boolean more = fetched.size() > limit;
        List<NoteChanges.Change> page = more ? fetched.subList(0, limit) : fetched;

        List<Long> noteIds = page.stream().filter(NoteChanges.Change::note).map(NoteChanges.Change::id).toList();
        List<Long> notebookIds = page.stream().filter(change -> !change.note()).map(NoteChanges.Change::id).toList();
        List<Note> visible = noteIds.isEmpty() ? List.of() : notes.findAll(
                AccessSpecifications.visibleNotes(viewer.familyId(), userId)
                        .and((root, query, builder) -> root.get("id").in(noteIds)),
                Sort.by("id"));
        List<Group> notebooks = notebookIds.isEmpty() ? List.of() : groups.findAll(
                AccessSpecifications.visibleNotebooks(viewer.familyId(), userId)
                        .and((root, query, builder) -> root.get("id").in(notebookIds)),
                Sort.by("id"));

        ListNoteChangesResponse.Builder response = ListNoteChangesResponse.newBuilder()
                .addAllNotes(toProto(viewer, visible))
                .setHasMore(more);
        notebooks.forEach(group -> response.addNotebooks(NotesMapper.toProto(group, noteCount(viewer, group))));
        Set<Long> seenNotes = new HashSet<>();
        visible.forEach(note -> seenNotes.add(note.getId()));
        noteIds.stream().filter(id -> !seenNotes.contains(id))
                .forEach(id -> response.addRemovedNoteIds(String.valueOf(id)));
        Set<Long> seenNotebooks = new HashSet<>();
        notebooks.forEach(group -> seenNotebooks.add(group.getId()));
        notebookIds.stream().filter(id -> !seenNotebooks.contains(id))
                .forEach(id -> response.addRemovedNotebookIds(String.valueOf(id)));

        long after = page.isEmpty() ? cursor.after() : page.get(page.size() - 1).position();
        long seen = Math.max(after, cursor.caughtUp());
        ChangeCursor next = more
                ? new ChangeCursor(viewer.familyId(), userId, after, cursor.caughtUp(), cursor.caughtUpAt())
                : new ChangeCursor(viewer.familyId(), userId, seen, seen, now);
        return response.setNextCursor(next.encode()).build();
    }

    private ChangeCursor resumed(String token, UUID familyId, UUID userId, Instant now) {
        ChangeCursor cursor;
        try {
            cursor = ChangeCursor.decode(token);
        } catch (IllegalArgumentException | DateTimeException ex) {
            throw ConnectException.invalidArgument("cursor is not valid");
        }
        if (!cursor.familyId().equals(familyId) || !cursor.userId().equals(userId)
                || cursor.caughtUpAt().isBefore(now.minus(NoteChanges.REMOVALS_REMEMBERED))
                || cursor.after() > changes.latest(familyId)) {
            throw ConnectException.failedPrecondition("this cursor can no longer be used, sync from the start");
        }
        return cursor;
    }

    GetNoteResponse getNote(GetNoteRequest request) {
        Viewer viewer = viewer();
        Seen seen = visibleNote(request.getNoteId(), viewer);
        return GetNoteResponse.newBuilder()
                .setNote(present(viewer, seen.note(), seen.access()))
                .build();
    }

    CreateNoteResponse createNote(CreateNoteRequest request) {
        Caller caller = callers.require();
        Viewer viewer = viewer(caller);

        String clientId = request.getClientId().isBlank() || viewer.userId() == null ? null : request.getClientId();
        if (clientId != null) {
            if (clientId.length() > MAX_CLIENT_ID_LENGTH) {
                throw ConnectException.invalidArgument("client_id is too long");
            }
            notes.lockCreation(viewer.familyId() + "/" + viewer.userId() + "/" + clientId);
            Optional<Note> existing = notes.findByFamilyIdAndOwnerUserIdAndClientId(
                    viewer.familyId(), viewer.userId(), clientId);
            if (existing.isPresent()) {
                Note found = existing.get();
                return CreateNoteResponse.newBuilder()
                        .setNote(present(viewer, found, access.note(viewer.familyId(), viewer.userId(), found)))
                        .build();
            }
        }

        String title = request.getTitle().trim();
        List<Block> blocks = request.getBlocksList();
        if (title.isEmpty()) {
            title = BlockCodec.preview(blocks);
        }
        if (title.isBlank()) {
            throw ConnectException.invalidArgument("a note needs a title or at least one block")
                    .because(ErrorReasons.TITLE_REQUIRED);
        }

        Group group = request.getNotebookId().isBlank()
                ? null
                : fileableNotebook(request.getNotebookId(), viewer);

        Note note = Note.of(viewer.familyId(), title, BlockCodec.toPlainText(blocks), group);
        note.owner(viewer.userId());
        note.identifiedBy(clientId);
        note.editedBy(viewer.userId());
        NoteDocument document = new NoteDocument(title, 0, 0, List.of(), Map.of());
        NoteMerge.replace(document, title, blocks, false, NoteDocuments.IDS);
        note.writeBlocks(BlockCodec.encode(document.blocks()), BlockCodec.toPlainText(document.blocks()));
        note.revise(document.titleRevision(), document.sequence());
        Note saved = notes.save(note);
        record(caller, saved.getId(), ActivityKind.ACTIVITY_KIND_CREATED, "");

        return CreateNoteResponse.newBuilder()
                .setNote(present(viewer, saved, access.note(viewer.familyId(), viewer.userId(), saved)))
                .build();
    }

    UpdateNoteResponse updateNote(UpdateNoteRequest request) {
        Caller caller = callers.require();
        lock(request.getNoteId(), viewer(caller));
        Seen seen = editableNote(request.getNoteId(), viewer(caller));
        Note note = seen.note();

        long expectedVersion = request.getExpectedVersion();
        long currentVersion = note.getVersion() == null ? 0 : note.getVersion();
        if (currentVersion != expectedVersion) {
            throw ConnectException.failedPrecondition(
                    "note version mismatch: expected %d, current %d", expectedVersion, currentVersion)
                    .because(ErrorReasons.NOTE_CHANGED);
        }

        String title = request.getTitle().trim().isEmpty() ? note.getTitle() : request.getTitle().trim();
        NoteDocument document = documents.load(note);
        List<Block> before = document.blocks();
        NoteMerge.replace(document, title, request.getBlocksList(), false, NoteDocuments.IDS);
        EditKind edit = EditKind.classify(note.getTitle(), before, title, document.blocks());

        if (documents.changed(note, document)) {
            versions.beforeReplace(note, userId(caller));
            note.editedBy(userId(caller));
        }
        documents.save(note, document);
        record(caller, note.getId(), edit.kind(), edit.detail());
        notes.flush();

        return UpdateNoteResponse.newBuilder().setNote(present(viewer(caller), note, seen.access())).build();
    }

    ApplyNoteOpsResponse applyNoteOps(ApplyNoteOpsRequest request) {
        Caller caller = callers.require();
        UUID userId = requireUserId(caller);
        Viewer viewer = viewer(caller);
        List<NoteOp> ops = validated(request.getOpsList());

        lock(request.getNoteId(), viewer);
        Seen seen = editableNote(request.getNoteId(), viewer);
        Note note = seen.note();

        NoteDocument document = documents.load(note);
        List<Block> before = document.blocks();
        NoteMerge merge = new NoteMerge(document, userId.toString(), NoteDocuments.IDS,
                documents.remembered(note.getId(), userId, ops.stream().map(NoteOp::getOpId).toList()));

        ApplyNoteOpsResponse.Builder response = ApplyNoteOpsResponse.newBuilder();
        for (NoteOp op : ops) {
            NoteMerge.Applied applied = merge.apply(op);
            if (applied.conflicted()) {
                response.addConflicts(NoteConflict.newBuilder()
                        .setOpId(op.getOpId())
                        .setKind(applied.kind())
                        .setBlockId(applied.blockId())
                        .setNewBlockId(applied.newBlockId()));
            }
        }

        if (documents.changed(note, document)) {
            boolean copied = merge.fresh().values().stream().anyMatch(applied ->
                    applied.kind() == NoteConflictKind.NOTE_CONFLICT_KIND_BLOCK_COPIED
                            || applied.kind() == NoteConflictKind.NOTE_CONFLICT_KIND_TITLE_COPIED);
            if (copied) {
                versions.beforeReplace(note, userId);
            } else {
                versions.beforeEdit(note, userId);
            }
            EditKind edit = EditKind.classify(note.getTitle(), before, document.title(), document.blocks());
            note.editedBy(userId);
            record(caller, note.getId(), edit.kind(), edit.detail());
        }
        documents.save(note, document);
        documents.remember(note.getId(), userId, merge.fresh());
        notes.flush();

        return response.setNote(present(viewer, note, seen.access())).build();
    }

    LinkBlockTaskResponse linkBlockTask(LinkBlockTaskRequest request) {
        Viewer viewer = viewer();
        String taskId = taskId(request.getTaskId());
        lock(request.getNoteId(), viewer);
        Seen seen = editableNote(request.getNoteId(), viewer);
        Note note = seen.note();

        NoteDocument document = documents.load(note);
        Block block = document.blocks().stream()
                .filter(candidate -> candidate.getId().equals(request.getBlockId()))
                .findFirst()
                .orElseThrow(() -> ConnectException.notFound("that block does not exist"));
        if (block.getType() != BlockType.BLOCK_TYPE_TODO) {
            throw ConnectException.invalidArgument("only a checklist item can become a task");
        }

        String current = block.getTaskId();
        if (current.isEmpty() || current.equals(request.getReplacesTaskId())) {
            NoteMerge.link(document, block.getId(), taskId);
            documents.save(note, document);
            notes.flush();
            current = taskId;
        }
        return LinkBlockTaskResponse.newBuilder()
                .setNote(present(viewer, note, seen.access()))
                .setTaskId(current)
                .build();
    }

    private static String taskId(String value) {
        try {
            return UUID.fromString(value).toString();
        } catch (IllegalArgumentException ex) {
            throw ConnectException.invalidArgument("task_id is not a uuid");
        }
    }

    private static List<NoteOp> validated(List<NoteOp> ops) {
        if (ops.size() > MAX_OPERATIONS) {
            throw ConnectException.invalidArgument("a batch holds at most " + MAX_OPERATIONS + " operations");
        }
        Set<String> ids = new HashSet<>();
        List<NoteOp> accepted = new ArrayList<>(ops.size());
        for (NoteOp op : ops) {
            if (op.getOpId().isBlank() || op.getOpId().length() > MAX_OPERATION_ID_LENGTH) {
                throw ConnectException.invalidArgument("op_id is required and at most "
                        + MAX_OPERATION_ID_LENGTH + " characters");
            }
            if (!ids.add(op.getOpId())) {
                throw ConnectException.invalidArgument("op_id repeats within the batch");
            }
            accepted.add(switch (op.getOpCase()) {
                case SET_TITLE -> {
                    String title = op.getSetTitle().getTitle().trim();
                    if (title.isEmpty() || title.codePointCount(0, title.length()) > MAX_TITLE_CODE_POINTS) {
                        ConnectException refused = ConnectException.invalidArgument(
                                "a title holds 1 to " + MAX_TITLE_CODE_POINTS + " characters");
                        throw title.isEmpty()
                                ? refused.because(ErrorReasons.TITLE_REQUIRED)
                                : refused.because(ErrorReasons.TEXT_TOO_LONG,
                                        ErrorReasons.tooLong("title", MAX_TITLE_CODE_POINTS));
                    }
                    yield op.toBuilder().setSetTitle(op.getSetTitle().toBuilder().setTitle(title)).build();
                }
                case INSERT_BLOCK -> required(op, op.getInsertBlock().hasBlock(), "block");
                case UPDATE_BLOCK -> required(op, !op.getUpdateBlock().getBlock().getId().isEmpty(), "block.id");
                case SET_CHECKED -> required(op, !op.getSetChecked().getBlockId().isEmpty(), "block_id");
                case MOVE_BLOCK -> required(op, !op.getMoveBlock().getBlockId().isEmpty(), "block_id");
                case DELETE_BLOCK -> required(op, !op.getDeleteBlock().getBlockId().isEmpty(), "block_id");
                case OP_NOT_SET -> throw ConnectException.invalidArgument("an operation is required");
            });
        }
        return accepted;
    }

    private static NoteOp required(NoteOp op, boolean present, String field) {
        if (!present) {
            throw ConnectException.invalidArgument(field + " is required");
        }
        return op;
    }

    private void lock(String noteId, Viewer viewer) {
        notes.lockForWrite(id(noteId, "note_id"), viewer.familyId());
    }

    MoveNoteResponse moveNote(MoveNoteRequest request) {
        Viewer viewer = viewer();
        lock(request.getNoteId(), viewer);
        Seen seen = managedNote(request.getNoteId(), viewer);
        Note note = seen.note();

        note.moveTo(request.getNotebookId().isBlank() ? null : fileableNotebook(request.getNotebookId(), viewer));
        return MoveNoteResponse.newBuilder()
                .setNote(present(viewer, note, access.note(viewer.familyId(), viewer.userId(), note)))
                .build();
    }

    ToggleStarResponse toggleStar(ToggleStarRequest request) {
        Caller caller = callers.require();
        Viewer viewer = viewer(caller);
        Seen seen = visibleNote(request.getNoteId(), viewer);

        stars.set(seen.note(), requireUserId(caller), request.getStarred());
        return ToggleStarResponse.newBuilder().setNote(present(viewer, seen.note(), seen.access())).build();
    }

    ArchiveNoteResponse archiveNote(ArchiveNoteRequest request) {
        Viewer viewer = viewer();
        lock(request.getNoteId(), viewer);
        Seen seen = editableNote(request.getNoteId(), viewer);

        seen.note().archive(request.getArchived());
        return ArchiveNoteResponse.newBuilder().setNote(present(viewer, seen.note(), seen.access())).build();
    }

    DeleteNoteResponse deleteNote(DeleteNoteRequest request) {
        Viewer viewer = viewer();
        lock(request.getNoteId(), viewer);
        managedNote(request.getNoteId(), viewer).note().trash(Instant.now());
        return DeleteNoteResponse.getDefaultInstance();
    }

    RestoreNoteResponse restoreNote(RestoreNoteRequest request) {
        Viewer viewer = viewer();
        Note note = ownedNote(request.getNoteId(), viewer);
        if (note.isTrashed()) {
            if (!note.getDeletedAt().isAfter(NoteTrash.cutoff())) {
                throw ConnectException.notFound("that note does not exist").because(ErrorReasons.NOTE_NOT_FOUND);
            }
            note.restore();
            notes.flush();
        }
        return RestoreNoteResponse.newBuilder()
                .setNote(present(viewer, note, access.note(viewer.familyId(), viewer.userId(), note)))
                .build();
    }

    PurgeNoteResponse purgeNote(PurgeNoteRequest request) {
        Note note = ownedNote(request.getNoteId(), viewer());
        if (!note.isTrashed()) {
            throw ConnectException.failedPrecondition("move the note to the trash before deleting it for good")
                    .because(ErrorReasons.NOTE_NOT_TRASHED);
        }
        trash.purge(note.getId());
        return PurgeNoteResponse.getDefaultInstance();
    }

    ListNoteVersionsResponse listNoteVersions(ListNoteVersionsRequest request) {
        Note note = editableNote(request.getNoteId(), viewer()).note();
        int pageSize = pageSize(request.getPageSize());
        long before = request.getPageToken().isEmpty()
                ? Long.MAX_VALUE
                : id(request.getPageToken(), "page_token");

        List<NoteVersions.Version> fetched = versions.page(note.getId(), before, pageSize + 1);
        List<NoteVersions.Version> page = fetched.size() > pageSize ? fetched.subList(0, pageSize) : fetched;

        ListNoteVersionsResponse.Builder response = ListNoteVersionsResponse.newBuilder();
        page.forEach(version -> response.addVersions(NotesMapper.toProto(version, false)));
        if (fetched.size() > pageSize) {
            response.setNextPageToken(String.valueOf(page.get(page.size() - 1).id()));
        }
        return response.build();
    }

    GetNoteVersionResponse getNoteVersion(GetNoteVersionRequest request) {
        Note note = editableNote(request.getNoteId(), viewer()).note();
        return GetNoteVersionResponse.newBuilder()
                .setVersion(NotesMapper.toProto(version(note, request.getVersionId()), true))
                .build();
    }

    RestoreNoteVersionResponse restoreNoteVersion(RestoreNoteVersionRequest request) {
        Caller caller = callers.require();
        lock(request.getNoteId(), viewer(caller));
        Seen seen = editableNote(request.getNoteId(), viewer(caller));
        Note note = seen.note();
        NoteVersions.Version version = version(note, request.getVersionId());
        List<Block> blocks = BlockCodec.decode(version.blocks(), "");

        versions.beforeReplace(note, userId(caller));
        note.editedBy(userId(caller));
        NoteDocument document = documents.load(note);
        NoteMerge.replace(document, version.title(), blocks, true, NoteDocuments.IDS);
        documents.save(note, document);
        record(caller, note.getId(), ActivityKind.ACTIVITY_KIND_EDITED, "");
        notes.flush();

        return RestoreNoteVersionResponse.newBuilder()
                .setNote(present(viewer(caller), note, seen.access()))
                .build();
    }

    private NoteVersions.Version version(Note note, String versionId) {
        return versions.find(note.getId(), id(versionId, "version_id"))
                .orElseThrow(() -> ConnectException.notFound("that version does not exist").because(ErrorReasons.NOTE_VERSION_NOT_FOUND));
    }

    private Note ownedNote(String noteId, Viewer viewer) {
        lock(noteId, viewer);
        return notes.findByIdAndFamilyId(id(noteId, "note_id"), viewer.familyId())
                .filter(note -> note.getOwnerUserId() == null || note.getOwnerUserId().equals(viewer.userId()))
                .orElseThrow(() -> ConnectException.notFound("that note does not exist").because(ErrorReasons.NOTE_NOT_FOUND));
    }

    UploadNoteImageResponse uploadNoteImage(UploadNoteImageRequest request) {
        AttachmentStore store = storage();

        ImageUpload.Accepted accepted;
        byte[] data = request.getImage().toByteArray();
        try {
            accepted = ImageUpload.validate(request.getContentType(), data);
        } catch (ImageUpload.Rejected ex) {
            throw ConnectException.invalidArgument(ex.getMessage()).because(ex.reason());
        }

        Caller caller = callers.require();
        Viewer viewer = viewer(caller);
        Note note = editableNote(request.getNoteId(), viewer).note();

        String key = ImageUpload.key(viewer.familyId(), note.getId(), data, accepted.extension());
        Attachments.Attachment kept = attachments.keep(store, viewer.familyId(), note.getId(), requireUserId(caller),
                key, "image" + accepted.extension(), accepted.contentType(), data);
        return UploadNoteImageResponse.newBuilder().setImageUrl("attachment:" + kept.id()).build();
    }

    CreateAttachmentUploadResponse createAttachmentUpload(CreateAttachmentUploadRequest request) {
        AttachmentStore store = storage();
        Caller caller = callers.require();
        Viewer viewer = viewer(caller);
        UUID userId = requireUserId(caller);

        String fileName;
        String contentType;
        int size;
        String clientUploadId;
        try {
            fileName = AttachmentRules.fileName(request.getFileName());
            contentType = AttachmentRules.type(request.getContentType());
            size = AttachmentRules.size(request.getSizeBytes());
            clientUploadId = AttachmentRules.clientUploadId(request.getClientUploadId());
        } catch (IllegalArgumentException ex) {
            throw ConnectException.invalidArgument(ex.getMessage());
        }
        Note note = editableNote(request.getNoteId(), viewer).note();

        Attachments.Attachment attachment;
        try {
            attachment = attachments.begin(
                    viewer.familyId(), note.getId(), userId, fileName, contentType, size, clientUploadId);
        } catch (IllegalArgumentException ex) {
            throw ConnectException.invalidArgument(ex.getMessage());
        }
        return CreateAttachmentUploadResponse.newBuilder()
                .setAttachment(NotesMapper.toProto(attachment))
                .setUploadUrl(attachments.uploadUrl(store, attachment))
                .setExpiresAt(NotesMapper.timestamp(Instant.now().plus(Attachments.UPLOAD_VALID)))
                .build();
    }

    ConfirmAttachmentUploadResponse confirmAttachmentUpload(ConfirmAttachmentUploadRequest request) {
        AttachmentStore store = storage();
        Attachments.Attachment attachment = read.execute(status -> confirmable(request));
        if (!attachment.confirmed()) {
            if (!attachments.uploaded(store, attachment)) {
                throw ConnectException.failedPrecondition("nothing has been uploaded yet");
            }
            try {
                attachments.verify(store, attachment);
            } catch (IllegalArgumentException ex) {
                throw ConnectException.invalidArgument(ex.getMessage());
            }
        }
        Attachments.Attachment confirmed = write.execute(status -> attachments.markConfirmed(confirmable(request)));
        return ConfirmAttachmentUploadResponse.newBuilder().setAttachment(NotesMapper.toProto(confirmed)).build();
    }

    private Attachments.Attachment confirmable(ConfirmAttachmentUploadRequest request) {
        Caller caller = callers.require();
        Viewer viewer = viewer(caller);
        Attachments.Attachment attachment = attachment(request.getAttachmentId(), viewer);
        if (!attachment.uploadedBy().equals(requireUserId(caller))) {
            throw ConnectException.notFound("that attachment does not exist");
        }
        editableNote(String.valueOf(attachment.noteId()), viewer);
        return attachment;
    }

    ListAttachmentsResponse listAttachments(ListAttachmentsRequest request) {
        Note note = visibleNote(request.getNoteId(), viewer()).note();
        ListAttachmentsResponse.Builder response = ListAttachmentsResponse.newBuilder();
        attachments.onNote(note.getId())
                .forEach(attachment -> response.addAttachments(NotesMapper.toProto(attachment)));
        return response.build();
    }

    GetAttachmentUrlResponse getAttachmentUrl(GetAttachmentUrlRequest request) {
        AttachmentStore store = storage();
        Viewer viewer = viewer();
        Attachments.Attachment attachment = attachment(request.getAttachmentId(), viewer);
        if (!attachment.confirmed() || !canSee(viewer, attachment.noteId())) {
            throw ConnectException.notFound("that attachment does not exist");
        }
        return GetAttachmentUrlResponse.newBuilder()
                .setUrl(attachments.downloadUrl(store, attachment))
                .setExpiresAt(NotesMapper.timestamp(Instant.now().plus(Attachments.LINK_VALID)))
                .build();
    }

    private AttachmentStore storage() {
        return attachments.store().orElseThrow(
                () -> ConnectException.unavailable("file storage is not configured on this server")
                        .because(ErrorReasons.IMAGE_STORAGE_UNAVAILABLE));
    }

    private Attachments.Attachment attachment(String attachmentId, Viewer viewer) {
        return attachments.find(viewer.familyId(), id(attachmentId, "attachment_id"))
                .filter(found -> found.noteId() != null)
                .orElseThrow(() -> ConnectException.notFound("that attachment does not exist"));
    }

    SearchResponse search(SearchRequest request) {
        Viewer viewer = viewer();

        String query = request.getQuery().trim();
        if (query.isEmpty()) {
            throw ConnectException.invalidArgument("query is required").because(ErrorReasons.QUERY_REQUIRED);
        }

        long started = System.nanoTime();
        int limit = request.getLimit() > 0 ? Math.min(request.getLimit(), MAX_PAGE_SIZE) : DEFAULT_SEARCH_LIMIT;

        SearchResponse.Builder response = SearchResponse.newBuilder();
        NoteSearch.Matches matches = searching.find(viewer.familyId(), query);
        List<Note> hits = new ArrayList<>(searched(viewer, matches.byTitle(), limit));
        if (hits.size() < limit) {
            hits.addAll(searched(viewer, matches.elsewhere(), limit - hits.size()));
        }

        Map<Long, Boolean> notebookVisible = new HashMap<>();
        for (Note note : hits) {
            List<Block> blocks = BlockCodec.decode(note.getBlocks(), note.getContent());
            SearchHit.Builder hit = SearchHit.newBuilder()
                    .setKind(request.getFacet() == SearchFacet.SEARCH_FACET_UNSPECIFIED
                            ? SearchFacet.SEARCH_FACET_NOTES
                            : request.getFacet())
                    .setNoteId(String.valueOf(note.getId()))
                    .setTitle(note.getTitle())
                    .setSnippet(BlockCodec.preview(blocks));
            if (note.getGroup() != null) {
                Group group = note.getGroup();
                hit.setNotebookId(String.valueOf(group.getId()));
                if (notebookVisible.computeIfAbsent(group.getId(),
                        id -> access.notebook(viewer.familyId(), viewer.userId(), group).visible())) {
                    hit.setContext(group.getTitle());
                }
            }
            if (note.getUpdatedAt() != null) {
                hit.setUpdatedAt(NotesMapper.timestamp(note.getUpdatedAt()));
            }
            response.addHits(hit);
        }

        return response
                .setSearchedNotes(hits.size())
                .setElapsedMs((int) ((System.nanoTime() - started) / 1_000_000))
                .build();
    }

    ShareNoteResponse shareNote(ShareNoteRequest request) {
        Caller caller = callers.require();
        UUID me = requireUserId(caller);
        UUID member = shareMember(request.getSubject(), request.getMemberUserId(), me);
        short permission = permission(request.getPermission());

        Note note = visibleNote(request.getNoteId(), viewer(caller)).note();
        if (!me.equals(note.getOwnerUserId())) {
            throw ConnectException.permissionDenied("only the note's owner can share it").because(ErrorReasons.OWNER_REQUIRED);
        }

        Share share = sharing.shareNote(caller.familyId(), note.getId(), member, permission, me);
        record(caller, note.getId(), ActivityKind.ACTIVITY_KIND_SHARED, member == null ? "" : member.toString());
        announce(share);
        return ShareNoteResponse.newBuilder().setShare(NotesMapper.toProto(share)).build();
    }

    ShareNotebookResponse shareNotebook(ShareNotebookRequest request) {
        Caller caller = callers.require();
        UUID me = requireUserId(caller);
        UUID member = shareMember(request.getSubject(), request.getMemberUserId(), me);
        short permission = permission(request.getPermission());

        Group group = visibleNotebook(request.getNotebookId(), viewer(caller));
        if (!me.equals(group.getOwnerUserId())) {
            throw ConnectException.permissionDenied("only the notebook's owner can share it").because(ErrorReasons.OWNER_REQUIRED);
        }

        Share share = sharing.shareNotebook(caller.familyId(), group.getId(), member, permission, me);
        announce(share);
        String detail = member == null ? "" : member.toString();
        for (Note note : notes.findByFamilyIdAndGroup_IdAndOwnerUserIdAndDeletedAtIsNull(caller.familyId(), group.getId(), me)) {
            record(caller, note.getId(), ActivityKind.ACTIVITY_KIND_SHARED, detail);
        }
        return ShareNotebookResponse.newBuilder().setShare(NotesMapper.toProto(share)).build();
    }

    UnshareResponse unshare(UnshareRequest request) {
        Viewer viewer = viewer();
        Long shareId = id(request.getShareId(), "share_id");
        boolean onNote = exactlyOneTarget(request.getNoteId(), request.getNotebookId());

        boolean revoked;
        if (onNote) {
            Note note = notes.findByIdAndFamilyId(id(request.getNoteId(), "note_id"), viewer.familyId())
                    .filter(found -> viewer.userId() != null && viewer.userId().equals(found.getOwnerUserId()))
                    .orElseThrow(() -> ConnectException.notFound("share not found").because(ErrorReasons.SHARE_NOT_FOUND));
            revoked = sharing.revokeFromNote(viewer.familyId(), note.getId(), shareId);
        } else {
            Group group = groups.findByIdAndFamilyId(id(request.getNotebookId(), "notebook_id"), viewer.familyId())
                    .filter(found -> viewer.userId() != null && viewer.userId().equals(found.getOwnerUserId()))
                    .orElseThrow(() -> ConnectException.notFound("share not found").because(ErrorReasons.SHARE_NOT_FOUND));
            revoked = sharing.revokeFromNotebook(viewer.familyId(), group.getId(), shareId);
        }
        if (!revoked) {
            throw ConnectException.notFound("share not found").because(ErrorReasons.SHARE_NOT_FOUND);
        }
        return UnshareResponse.getDefaultInstance();
    }

    ListSharesResponse listShares(ListSharesRequest request) {
        Viewer viewer = viewer();
        boolean onNote = exactlyOneTarget(request.getNoteId(), request.getNotebookId());

        List<Share> shares = onNote
                ? sharing.onNote(viewer.familyId(), visibleNote(request.getNoteId(), viewer).note().getId())
                : sharing.onNotebook(viewer.familyId(), visibleNotebook(request.getNotebookId(), viewer).getId());

        ListSharesResponse.Builder response = ListSharesResponse.newBuilder();
        shares.forEach(share -> response.addShares(NotesMapper.toProto(share)));
        return response.build();
    }

    ListSharedWithMeResponse listSharedWithMe(ListSharedWithMeRequest request) {
        Viewer viewer = viewer();
        int pageSize = pageSize(request.getPageSize());

        List<Note> shared = notes.findAll(
                AccessSpecifications.sharedWithMe(viewer.familyId(), viewer.userId())
                        .and((root, query, builder) -> builder.isFalse(root.get("archived"))),
                PageRequest.of(0, pageSize, Sort.by(Sort.Direction.DESC, "updatedAt"))).getContent();

        ListSharedWithMeResponse.Builder response = ListSharedWithMeResponse.newBuilder()
                .addAllNotes(toProto(viewer, shared));
        for (Group group : groups.findAll(
                AccessSpecifications.notebooksSharedWithMe(viewer.familyId(), viewer.userId()),
                Sort.by(Sort.Direction.ASC, "title"))) {
            response.addNotebooks(NotesMapper.toProto(group, noteCount(viewer, group)));
        }
        return response.build();
    }

    AddCommentResponse addComment(AddCommentRequest request) {
        Caller caller = callers.require();
        Note note = visibleNote(request.getNoteId(), viewer(caller)).note();

        String body = request.getBody().trim();
        if (body.isEmpty()) {
            throw ConnectException.invalidArgument("body is required").because(ErrorReasons.COMMENT_REQUIRED);
        }
        if (body.codePointCount(0, body.length()) > MAX_COMMENT_CODE_POINTS) {
            throw ConnectException.invalidArgument(
                    "a comment holds at most " + MAX_COMMENT_CODE_POINTS + " characters")
                    .because(ErrorReasons.TEXT_TOO_LONG, ErrorReasons.tooLong("body", MAX_COMMENT_CODE_POINTS));
        }

        NoteComment comment = comments.save(
                NoteComment.of(caller.familyId(), note.getId(), requireUserId(caller), body));
        record(caller, note.getId(), ActivityKind.ACTIVITY_KIND_COMMENTED, BlockCodec.preview(body));
        events.commented(note, comment.getId(), comment.getAuthorUserId());

        return AddCommentResponse.newBuilder().setComment(NotesMapper.toProto(comment)).build();
    }

    ListCommentsResponse listComments(ListCommentsRequest request) {
        Viewer viewer = viewer();
        Long noteId = id(request.getNoteId(), "note_id");

        ListCommentsResponse.Builder response = ListCommentsResponse.newBuilder();
        if (!canSee(viewer, noteId)) {
            return response.build();
        }
        comments.findForNote(viewer.familyId(), noteId, request.getIncludeResolved())
                .forEach(comment -> response.addComments(NotesMapper.toProto(comment)));
        return response.build();
    }

    ResolveCommentResponse resolveComment(ResolveCommentRequest request) {
        Caller caller = callers.require();
        UUID userId = requireUserId(caller);

        NoteComment comment = comments.findByIdAndFamilyId(id(request.getCommentId(), "comment_id"), caller.familyId())
                .orElseThrow(() -> ConnectException.notFound("comment not found").because(ErrorReasons.COMMENT_NOT_FOUND));
        Note note = notes.findByIdAndFamilyIdAndDeletedAtIsNull(comment.getNoteId(), caller.familyId())
                .orElseThrow(() -> ConnectException.notFound("comment not found").because(ErrorReasons.COMMENT_NOT_FOUND));

        if (!access.note(caller.familyId(), userId, note).visible()) {
            throw ConnectException.notFound("comment not found").because(ErrorReasons.COMMENT_NOT_FOUND);
        }
        if (!userId.equals(comment.getAuthorUserId()) && !userId.equals(note.getOwnerUserId())) {
            throw ConnectException.notFound("comment not found").because(ErrorReasons.COMMENT_NOT_FOUND);
        }

        comment.resolve(request.getResolved());
        return ResolveCommentResponse.newBuilder().setComment(NotesMapper.toProto(comment)).build();
    }

    ListActivityResponse listActivity(ListActivityRequest request) {
        Viewer viewer = viewer();
        Long noteId = id(request.getNoteId(), "note_id");

        int limit = request.getLimit() > 0
                ? Math.min(request.getLimit(), MAX_ACTIVITY_LIMIT)
                : DEFAULT_ACTIVITY_LIMIT;

        ListActivityResponse.Builder response = ListActivityResponse.newBuilder();
        if (!canSee(viewer, noteId)) {
            return response.build();
        }
        activity.findForNote(viewer.familyId(), noteId, PageRequest.of(0, limit))
                .forEach(entry -> response.addActivity(NotesMapper.toProto(entry)));
        return response.build();
    }

    private void announce(Share share) {
        if (share.getVersion() != null && share.getVersion() == 0) {
            events.shared(share);
        }
    }

    private void record(Caller caller, Long noteId, ActivityKind kind, String detail) {
        activity.save(NoteActivity.of(caller.familyId(), noteId, requireUserId(caller), kind.getNumber(), detail));
    }

    private record Viewer(UUID familyId, UUID userId) {
    }

    private record Seen(Note note, NoteAccess access) {
    }

    private Viewer viewer() {
        return viewer(callers.require());
    }

    private static Viewer viewer(Caller caller) {
        return new Viewer(caller.familyId(), userId(caller));
    }

    private List<com.nnc.familymanager.notes.v1.Note> toProto(Viewer viewer, List<Note> page) {
        Map<Long, NoteAccess> grants = access.notes(viewer.familyId(), viewer.userId(), page);
        List<com.nnc.familymanager.notes.v1.Note> out = new ArrayList<>(page.size());
        Set<Long> starred = stars.among(viewer.userId(), grants.keySet());
        for (Note note : page) {
            out.add(NotesMapper.toProto(note, grants.get(note.getId()), starred.contains(note.getId())));
        }
        return out;
    }

    private com.nnc.familymanager.notes.v1.Note present(Viewer viewer, Note note, NoteAccess grant) {
        return NotesMapper.toProto(note, grant,
                stars.among(viewer.userId(), List.of(note.getId())).contains(note.getId()));
    }

    private long noteCount(Viewer viewer, Group group) {
        Long groupId = group.getId();
        return notes.count(AccessSpecifications.visibleNotes(viewer.familyId(), viewer.userId())
                .and((root, query, builder) -> builder.equal(root.get("group").get("id"), groupId)));
    }

    private boolean canSee(Viewer viewer, Long noteId) {
        return notes.findWithRelationsByIdAndFamilyIdAndDeletedAtIsNull(noteId, viewer.familyId())
                .map(note -> access.note(viewer.familyId(), viewer.userId(), note).visible())
                .orElse(false);
    }

    private Seen visibleNote(String noteId, Viewer viewer) {
        Note note = notes.findWithRelationsByIdAndFamilyIdAndDeletedAtIsNull(id(noteId, "note_id"), viewer.familyId())
                .orElseThrow(() -> ConnectException.notFound("that note does not exist").because(ErrorReasons.NOTE_NOT_FOUND));
        NoteAccess grant = access.note(viewer.familyId(), viewer.userId(), note);
        if (!grant.visible()) {
            throw ConnectException.notFound("that note does not exist").because(ErrorReasons.NOTE_NOT_FOUND);
        }
        return new Seen(note, grant);
    }

    private Seen editableNote(String noteId, Viewer viewer) {
        Seen seen = visibleNote(noteId, viewer);
        if (!seen.access().canEdit()) {
            throw ConnectException.permissionDenied("this note is shared with you to view, not to edit").because(ErrorReasons.VIEW_ONLY);
        }
        return seen;
    }

    private Seen managedNote(String noteId, Viewer viewer) {
        Seen seen = visibleNote(noteId, viewer);
        if (!seen.access().canManage()) {
            throw ConnectException.permissionDenied("only the note's owner can do that").because(ErrorReasons.OWNER_REQUIRED);
        }
        return seen;
    }

    private Group visibleNotebook(String notebookId, Viewer viewer) {
        return notebookWith(notebookId, viewer, grant -> true, "", ErrorReasons.VIEW_ONLY);
    }

    private Group fileableNotebook(String notebookId, Viewer viewer) {
        return notebookWith(notebookId, viewer, NotebookAccess::canFile,
                "this notebook is shared with you to view, not to add notes to", ErrorReasons.VIEW_ONLY);
    }

    private Group managedNotebook(String notebookId, Viewer viewer) {
        return notebookWith(notebookId, viewer, NotebookAccess::canManage, "only the notebook's owner can do that",
                ErrorReasons.OWNER_REQUIRED);
    }

    private Group notebookWith(String notebookId, Viewer viewer,
                               Function<NotebookAccess, Boolean> allowed, String refusal, String reason) {
        Group group = groups.findByIdAndFamilyId(id(notebookId, "notebook_id"), viewer.familyId())
                .orElseThrow(() -> ConnectException.notFound("that notebook does not exist").because(ErrorReasons.NOTEBOOK_NOT_FOUND));
        NotebookAccess grant = access.notebook(viewer.familyId(), viewer.userId(), group);
        if (!grant.visible()) {
            throw ConnectException.notFound("that notebook does not exist").because(ErrorReasons.NOTEBOOK_NOT_FOUND);
        }
        if (!allowed.apply(grant)) {
            throw ConnectException.permissionDenied(refusal).because(reason);
        }
        return group;
    }

    private static UUID shareMember(ShareSubject subject, String memberUserId, UUID me) {
        return switch (subject) {
            case SHARE_SUBJECT_MEMBER -> {
                UUID member;
                try {
                    member = UUID.fromString(memberUserId.trim());
                } catch (IllegalArgumentException ex) {
                    throw ConnectException.invalidArgument("member_user_id is required when subject is MEMBER");
                }
                if (member.equals(me)) {
                    throw ConnectException.invalidArgument("you already own this").because(ErrorReasons.ALREADY_OWNER);
                }
                yield member;
            }
            case SHARE_SUBJECT_FAMILY -> {
                if (!memberUserId.isBlank()) {
                    throw ConnectException.invalidArgument("member_user_id must be empty when subject is FAMILY");
                }
                yield null;
            }
            default -> throw ConnectException.invalidArgument("subject must be MEMBER or FAMILY");
        };
    }

    private static short permission(SharePermission permission) {
        return permission == SharePermission.SHARE_PERMISSION_EDIT ? Share.EDIT : Share.VIEW;
    }

    private static boolean exactlyOneTarget(String noteId, String notebookId) {
        boolean note = !noteId.isBlank();
        boolean notebook = !notebookId.isBlank();
        if (note == notebook) {
            throw ConnectException.invalidArgument("exactly one of note_id and notebook_id is required");
        }
        return note;
    }

    private static int pageSize(int requested) {
        return requested > 0 ? Math.min(requested, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE;
    }

    private List<Note> searched(Viewer viewer, List<Long> ids, int limit) {
        if (ids.isEmpty()) {
            return List.of();
        }
        return notes.findAll(
                AccessSpecifications.visibleNotes(viewer.familyId(), viewer.userId())
                        .and((root, query, builder) -> builder.and(
                                builder.isFalse(root.get("archived")),
                                root.get("id").in(ids))),
                PageRequest.of(0, limit, Sort.by(Sort.Direction.DESC, "updatedAt", "id"))).getContent();
    }

    private static Specification<Note> filter(
            UUID familyId, Long notebookId, boolean includeArchived, boolean archivedOnly) {
        return (root, query, builder) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(builder.equal(root.get("familyId"), familyId));

            if (notebookId != null) {
                predicates.add(builder.equal(root.get("group").get("id"), notebookId));
            }
            if (archivedOnly) {
                predicates.add(builder.isTrue(root.get("archived")));
            } else if (!includeArchived) {
                predicates.add(builder.isFalse(root.get("archived")));
            }
            return builder.and(predicates.toArray(Predicate[]::new));
        };
    }

    private static Long id(String raw, String field) {
        try {
            return Long.valueOf(raw.trim());
        } catch (NumberFormatException ex) {
            throw ConnectException.invalidArgument(field + " is not a valid id");
        }
    }

    private static UUID requireUserId(Caller caller) {
        UUID userId = userId(caller);
        if (userId == null) {
            throw ConnectException.invalidArgument("the caller's subject is not a user id");
        }
        return userId;
    }

    private static UUID userId(Caller caller) {
        try {
            return UUID.fromString(caller.userId());
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }
}
