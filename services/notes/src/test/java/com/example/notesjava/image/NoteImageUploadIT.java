package com.example.notesjava.image;

import com.example.notesjava.common.connect.ConnectCode;
import com.example.notesjava.common.connect.ConnectException;
import com.example.notesjava.common.security.Caller;
import com.example.notesjava.common.security.CallerContext;
import com.example.notesjava.note.rpc.NotesRpcService;
import com.example.notesjava.support.AbstractIntegrationTest;
import com.google.protobuf.ByteString;
import com.example.notesjava.attachment.AttachmentStore;
import com.example.notesjava.attachment.Attachments;
import com.nnc.familymanager.notes.v1.Attachment;
import com.nnc.familymanager.notes.v1.ConfirmAttachmentUploadRequest;
import com.nnc.familymanager.notes.v1.CreateAttachmentUploadRequest;
import com.nnc.familymanager.notes.v1.CreateAttachmentUploadResponse;
import com.nnc.familymanager.notes.v1.CreateNoteRequest;
import com.nnc.familymanager.notes.v1.DeleteNoteRequest;
import com.nnc.familymanager.notes.v1.GetAttachmentUrlRequest;
import com.nnc.familymanager.notes.v1.GetAttachmentUrlResponse;
import com.nnc.familymanager.notes.v1.ListAttachmentsRequest;
import com.nnc.familymanager.notes.v1.ListAttachmentsResponse;
import com.nnc.familymanager.notes.v1.PurgeNoteRequest;
import com.nnc.familymanager.notes.v1.CreateNoteResponse;
import com.nnc.familymanager.notes.v1.ShareNoteRequest;
import com.nnc.familymanager.notes.v1.SharePermission;
import com.nnc.familymanager.notes.v1.ShareSubject;
import com.nnc.familymanager.notes.v1.UploadNoteImageRequest;
import com.nnc.familymanager.notes.v1.UploadNoteImageResponse;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.SetBucketPolicyArgs;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.scheduling.config.FixedDelayTask;
import org.springframework.scheduling.config.ScheduledTaskHolder;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.when;

@SpringBootTest
@Testcontainers
class NoteImageUploadIT extends AbstractIntegrationTest {

    private static final UUID FAMILY = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private static final String USER = "11111111-1111-1111-1111-111111111111";
    private static final String OTHER = "33333333-3333-3333-3333-333333333333";

    private static final int S3_PORT = 8333;
    private static final String ACCESS_KEY = "notes-it";
    private static final String SECRET_KEY = "notes-it-secret";

    @Container
    static final GenericContainer<?> SEAWEEDFS = new GenericContainer<>(
            "chrislusf/seaweedfs:4.56@sha256:01e431db4f26c46be5c9a038e52931e7a067066b4d1fa3cbf08f720481f8466d")
            .withCommand("server", "-ip=127.0.0.1", "-ip.bind=127.0.0.1", "-s3", "-s3.ip.bind=0.0.0.0",
                    "-s3.port.iceberg=0", "-s3.port.lance=0", "-master.telemetry=false")
            .withEnv("AWS_ACCESS_KEY_ID", ACCESS_KEY)
            .withEnv("AWS_SECRET_ACCESS_KEY", SECRET_KEY)
            .withExposedPorts(S3_PORT)
            .waitingFor(Wait.forHttp("/healthz").forPort(S3_PORT));

    private static String s3Url() {
        return "http://" + SEAWEEDFS.getHost() + ":" + SEAWEEDFS.getMappedPort(S3_PORT);
    }

    @DynamicPropertySource
    static void storage(DynamicPropertyRegistry registry) {
        registry.add("notes.storage.provider", () -> "minio");
        registry.add("notes.storage.endpoint", NoteImageUploadIT::s3Url);
        registry.add("notes.storage.access-key", () -> ACCESS_KEY);
        registry.add("notes.storage.secret-key", () -> SECRET_KEY);
        registry.add("notes.storage.attachments-bucket", () -> "notes-it");
    }

    @Autowired
    private NotesRpcService rpc;

    @MockitoBean
    private CallerContext callers;

    @Autowired
    private Attachments attachments;

    @MockitoSpyBean
    private AttachmentStore attachmentStore;

    @Autowired
    private ScheduledTaskHolder scheduledTasks;

    @Autowired
    private JdbcTemplate jdbc;

    @BeforeEach
    void caller() {
        actAs(USER);
    }

    private void actAs(String userId) {
        when(callers.require()).thenReturn(new Caller(userId, FAMILY, userId + "@example.test"));
        when(callers.requireFamilyId()).thenReturn(FAMILY);
    }

    private String createNote() {
        return ((CreateNoteResponse) rpc.procedure("CreateNote").invoke(
                CreateNoteRequest.newBuilder().setTitle("with a picture").build())).getNote().getId();
    }

    private String upload(String noteId, String contentType, byte[] image) {
        return ((UploadNoteImageResponse) rpc.procedure("UploadNoteImage").invoke(UploadNoteImageRequest.newBuilder()
                .setNoteId(noteId)
                .setContentType(contentType)
                .setImage(ByteString.copyFrom(image))
                .build())).getImageUrl();
    }

    @Test
    void anUploadedImageIsStoredPrivatelyAndReadThroughAShortLink() throws Exception {
        String noteId = createNote();

        String reference = upload(noteId, "image/png", ImageUploadTest.PNG);

        assertThat(reference).startsWith("attachment:");
        assertThat(upload(noteId, "image/png", ImageUploadTest.PNG)).isEqualTo(reference);
        String url = link(reference.substring("attachment:".length()));
        assertThat(url).contains("X-Amz-Expires=300");
        HttpResponse<byte[]> fetched = send(HttpRequest.newBuilder(URI.create(url)).GET());
        assertThat(fetched.statusCode()).isEqualTo(200);
        assertThat(fetched.body()).isEqualTo(ImageUploadTest.PNG);
        assertThat(fetched.headers().firstValue("Content-Type")).hasValue("image/png");
        assertThat(send(HttpRequest.newBuilder(URI.create(unsigned(url))).GET()).statusCode()).isEqualTo(403);
        assertThat(send(HttpRequest.newBuilder(URI.create(s3Url() + "/notes-it/")).GET()).statusCode())
                .isEqualTo(403);
    }

    @Test
    void thePublicBucketOfAnEarlierVersionKeepsItsPolicyAndGetsNoAttachments() throws Exception {
        publicBucket("earlier-images");
        AttachmentStore store = store("earlier-images", "earlier-private");

        store.put("probe.png", ImageUploadTest.PNG, "image/png");

        assertThat(anonymousStatus("/earlier-images/old.png")).isEqualTo(200);
        assertThat(anonymousStatus("/earlier-images/probe.png")).isEqualTo(404);
        assertThat(anonymousStatus("/earlier-private/probe.png")).isEqualTo(403);
    }

    @Test
    void aBucketThatGrantsPublicAccessIsRefusedAndLeftAsItIs() throws Exception {
        publicBucket("left-public");
        AttachmentStore store = store("notes", "left-public");

        assertThatThrownBy(() -> store.put("probe.png", ImageUploadTest.PNG, "image/png"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("left-public");

        assertThat(anonymousStatus("/left-public/old.png")).isEqualTo(200);
        assertThat(anonymousStatus("/left-public/probe.png")).isEqualTo(404);
    }

    private void publicBucket(String bucket) throws Exception {
        MinioClient admin = admin();
        admin.makeBucket(MakeBucketArgs.builder().bucket(bucket).build());
        admin.setBucketPolicy(SetBucketPolicyArgs.builder().bucket(bucket).config("""
                {"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"AWS":["*"]},
                "Action":["s3:GetObject"],"Resource":["arn:aws:s3:::%s/*"]}]}""".formatted(bucket)).build());
        admin.putObject(PutObjectArgs.builder()
                .bucket(bucket)
                .object("old.png")
                .data(ImageUploadTest.PNG, ImageUploadTest.PNG.length)
                .contentType("image/png")
                .build());
    }

    private AttachmentStore store(String bucket, String attachmentsBucket) {
        return new AttachmentStore(new StorageProperties(
                "minio", s3Url(), ACCESS_KEY, SECRET_KEY, false, bucket, s3Url(), attachmentsBucket));
    }

    private int anonymousStatus(String path) throws Exception {
        return send(HttpRequest.newBuilder(URI.create(s3Url() + path)).GET()).statusCode();
    }

    @Test
    void aFileIsUploadedThroughAShortLinkThenConfirmed() throws Exception {
        String noteId = createNote();
        byte[] pdf = "%PDF-1.7 receipt".getBytes(StandardCharsets.US_ASCII);

        CreateAttachmentUploadResponse upload = begin(noteId, "receipt.pdf", "application/pdf", pdf.length);
        String id = upload.getAttachment().getId();
        assertThat(code(() -> link(id))).isEqualTo(ConnectCode.NOT_FOUND);
        assertThat(code(() -> confirm(id))).isEqualTo(ConnectCode.FAILED_PRECONDITION);
        assertThat(attachmentsOf(noteId)).isEmpty();

        assertThat(put(upload.getUploadUrl(), pdf)).isEqualTo(200);
        confirm(id);
        confirm(id);

        assertThat(attachmentsOf(noteId)).extracting(Attachment::getFileName).containsExactly("receipt.pdf");
        String url = link(id);
        assertThat(send(HttpRequest.newBuilder(URI.create(url)).GET()).body()).isEqualTo(pdf);
        assertThat(send(HttpRequest.newBuilder(URI.create(unsigned(url))).GET()).statusCode()).isEqualTo(403);
        assertThat(put(upload.getUploadUrl(), "%PDF-1.7 replaced afterwards".getBytes(StandardCharsets.US_ASCII)))
                .isEqualTo(403);
        assertThat(send(HttpRequest.newBuilder(URI.create(link(id))).GET()).body()).isEqualTo(pdf);

        actAs(OTHER);
        assertThat(code(() -> link(id))).isEqualTo(ConnectCode.NOT_FOUND);
        assertThat(code(() -> attachmentsOf(noteId))).isEqualTo(ConnectCode.NOT_FOUND);
    }

    @Test
    void aFileThatDoesNotMatchWhatWasDeclaredIsRefused() throws Exception {
        String noteId = createNote();
        byte[] pdf = "%PDF-1.7 receipt".getBytes(StandardCharsets.US_ASCII);

        CreateAttachmentUploadResponse bigger = begin(noteId, "a.pdf", "application/pdf", 4);
        assertThat(put(bigger.getUploadUrl(), pdf)).isEqualTo(403);
        assertThat(code(() -> confirm(bigger.getAttachment().getId()))).isEqualTo(ConnectCode.FAILED_PRECONDITION);
        CreateAttachmentUploadResponse disguised = begin(noteId, "a.png", "image/png", pdf.length);
        put(disguised.getUploadUrl(), pdf);
        assertThat(code(() -> confirm(disguised.getAttachment().getId()))).isEqualTo(ConnectCode.INVALID_ARGUMENT);

        assertThat(attachmentsOf(noteId)).isEmpty();
        assertThat(code(() -> begin(noteId, "x.html", "text/html", 10))).isEqualTo(ConnectCode.INVALID_ARGUMENT);
    }

    @Test
    void filesGoWithAPurgedNoteAndUnfinishedUploadsAreRemoved() throws Exception {
        String noteId = createNote();
        byte[] pdf = "%PDF-1.7 receipt".getBytes(StandardCharsets.US_ASCII);
        CreateAttachmentUploadResponse upload = begin(noteId, "kept.pdf", "application/pdf", pdf.length);
        put(upload.getUploadUrl(), pdf);
        confirm(upload.getAttachment().getId());
        String url = link(upload.getAttachment().getId());
        CreateAttachmentUploadResponse abandoned = begin(noteId, "half.pdf", "application/pdf", pdf.length);
        put(abandoned.getUploadUrl(), pdf);

        attachments.cleanUp();
        assertThat(rows(noteId)).isEqualTo(2);
        jdbc.update("UPDATE note_attachments SET created_at = now() - INTERVAL '2 days' WHERE file_name = 'half.pdf'");
        attachments.cleanUp();
        assertThat(rows(noteId)).isEqualTo(1);

        rpc.procedure("DeleteNote").invoke(DeleteNoteRequest.newBuilder().setNoteId(noteId).build());
        attachments.cleanUp();
        assertThat(send(HttpRequest.newBuilder(URI.create(url)).GET()).statusCode()).isEqualTo(200);
        rpc.procedure("PurgeNote").invoke(PurgeNoteRequest.newBuilder().setNoteId(noteId).build());
        attachments.cleanUp();

        assertThat(send(HttpRequest.newBuilder(URI.create(url)).GET()).statusCode()).isEqualTo(404);
    }

    private int rows(String noteId) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM note_attachments WHERE note_id = ?",
                Integer.class, Long.valueOf(noteId));
    }

    private CreateAttachmentUploadResponse begin(String noteId, String name, String type, int size) {
        return begin(noteId, name, type, size, "");
    }

    private CreateAttachmentUploadResponse begin(String noteId, String name, String type, int size,
                                                 String clientUploadId) {
        return (CreateAttachmentUploadResponse) rpc.procedure("CreateAttachmentUpload").invoke(
                CreateAttachmentUploadRequest.newBuilder().setNoteId(noteId).setFileName(name)
                        .setContentType(type).setSizeBytes(size).setClientUploadId(clientUploadId).build());
    }

    private int pendingRows(String noteId) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM note_attachments WHERE note_id = ? AND confirmed_at IS NULL",
                Integer.class, Long.valueOf(noteId));
    }

    @Test
    void aRetryWithTheSameClientUploadIdReusesThePendingRow() throws Exception {
        String noteId = createNote();
        byte[] pdf = "%PDF-1.7 receipt".getBytes(StandardCharsets.US_ASCII);

        CreateAttachmentUploadResponse first = begin(noteId, "r.pdf", "application/pdf", pdf.length, "u-retry_1");
        CreateAttachmentUploadResponse second = begin(noteId, "r.pdf", "application/pdf", pdf.length, "u-retry_1");
        CreateAttachmentUploadResponse third = begin(noteId, "r.pdf", "application/pdf", pdf.length, "u-retry_1");

        assertThat(second.getAttachment().getId()).isEqualTo(first.getAttachment().getId());
        assertThat(third.getAttachment().getId()).isEqualTo(first.getAttachment().getId());
        assertThat(pendingRows(noteId)).isEqualTo(1);
        assertThat(put(third.getUploadUrl(), pdf)).isEqualTo(200);
        confirm(third.getAttachment().getId());
        assertThat(attachmentsOf(noteId)).extracting(Attachment::getFileName).containsExactly("r.pdf");

        CreateAttachmentUploadResponse after = begin(noteId, "r.pdf", "application/pdf", pdf.length, "u-retry_1");
        assertThat(after.getAttachment().getId()).isNotEqualTo(first.getAttachment().getId());
    }

    @Test
    void differentOrMissingClientUploadIdsGetTheirOwnRows() {
        String noteId = createNote();

        begin(noteId, "a.pdf", "application/pdf", 10, "u1");
        begin(noteId, "a.pdf", "application/pdf", 10, "u2");
        assertThat(pendingRows(noteId)).isEqualTo(2);
        begin(noteId, "a.pdf", "application/pdf", 10);
        begin(noteId, "a.pdf", "application/pdf", 10);
        assertThat(pendingRows(noteId)).isEqualTo(4);

        rpc.procedure("ShareNote").invoke(ShareNoteRequest.newBuilder()
                .setNoteId(noteId)
                .setSubject(ShareSubject.SHARE_SUBJECT_MEMBER)
                .setMemberUserId(OTHER)
                .setPermission(SharePermission.SHARE_PERMISSION_EDIT)
                .build());
        actAs(OTHER);
        begin(noteId, "a.pdf", "application/pdf", 10, "u1");
        assertThat(pendingRows(noteId)).isEqualTo(5);
    }

    @Test
    void aBadOrReusedClientUploadIdIsRefused() {
        String noteId = createNote();

        for (String bad : List.of("has space", "slash/id", "\u0456\u0434", "x".repeat(65))) {
            assertThat(code(() -> begin(noteId, "a.pdf", "application/pdf", 10, bad)))
                    .isEqualTo(ConnectCode.INVALID_ARGUMENT);
        }
        begin(noteId, "a.pdf", "application/pdf", 10, "u1");
        assertThat(code(() -> begin(noteId, "a.pdf", "application/pdf", 11, "u1")))
                .isEqualTo(ConnectCode.INVALID_ARGUMENT);
        assertThat(code(() -> begin(noteId, "b.pdf", "application/pdf", 10, "u1")))
                .isEqualTo(ConnectCode.INVALID_ARGUMENT);
        assertThat(pendingRows(noteId)).isEqualTo(1);
    }

    @Test
    void staleRowsWithAClientUploadIdAreStillCleanedUp() {
        String noteId = createNote();
        begin(noteId, "a.pdf", "application/pdf", 10, "u-stale");
        jdbc.update("UPDATE note_attachments SET created_at = now() - INTERVAL '2 days' WHERE client_upload_id = 'u-stale'");

        attachments.cleanUp();

        assertThat(pendingRows(noteId)).isZero();
        assertThat(begin(noteId, "a.pdf", "application/pdf", 10, "u-stale").getAttachment().getId()).isNotEmpty();
    }

    @Test
    void unfinishedUploadsAreCleanedOnTheHourlySchedule() {
        assertThat(Attachments.UNFINISHED_KEPT).isEqualTo(Duration.ofHours(24));
        assertThat(scheduledTasks.getScheduledTasks()).anySatisfy(scheduled -> {
            assertThat(scheduled.getTask()).isInstanceOf(FixedDelayTask.class);
            assertThat(((FixedDelayTask) scheduled.getTask()).getIntervalDuration()).isEqualTo(Duration.ofHours(1));
            assertThat(scheduled.getTask().getRunnable().toString()).contains("NoteMaintenance.hourly");
        });
    }

    @Test
    void aConfirmRetriedAfterTheStoreStepSucceededStillConfirms() throws Exception {
        String noteId = createNote();
        byte[] pdf = "%PDF-1.7 receipt".getBytes(StandardCharsets.US_ASCII);
        CreateAttachmentUploadResponse upload = begin(noteId, "retry.pdf", "application/pdf", pdf.length);
        put(upload.getUploadUrl(), pdf);
        Attachments.Attachment pending = attachments.find(FAMILY, Long.parseLong(upload.getAttachment().getId())).orElseThrow();
        attachments.verify(attachmentStore, pending);

        confirm(upload.getAttachment().getId());

        assertThat(attachmentsOf(noteId)).extracting(Attachment::getFileName).containsExactly("retry.pdf");
        assertThat(send(HttpRequest.newBuilder(URI.create(link(upload.getAttachment().getId()))).GET()).body()).isEqualTo(pdf);
    }

    @Test
    void confirmTalksToStorageOutsideAnyTransaction() throws Exception {
        String noteId = createNote();
        byte[] pdf = "%PDF-1.7 receipt".getBytes(StandardCharsets.US_ASCII);
        CreateAttachmentUploadResponse upload = begin(noteId, "t.pdf", "application/pdf", pdf.length);
        put(upload.getUploadUrl(), pdf);
        List<String> inTransaction = new ArrayList<>();
        doAnswer(call -> {
            if (TransactionSynchronizationManager.isActualTransactionActive()) {
                inTransaction.add(call.getMethod().getName());
            }
            return call.callRealMethod();
        }).when(attachmentStore).size(anyString());
        doAnswer(call -> {
            if (TransactionSynchronizationManager.isActualTransactionActive()) {
                inTransaction.add(call.getMethod().getName());
            }
            return call.callRealMethod();
        }).when(attachmentStore).copy(anyString(), anyString());
        doAnswer(call -> {
            if (TransactionSynchronizationManager.isActualTransactionActive()) {
                inTransaction.add(call.getMethod().getName());
            }
            return call.callRealMethod();
        }).when(attachmentStore).head(anyString(), anyInt());
        doAnswer(call -> {
            if (TransactionSynchronizationManager.isActualTransactionActive()) {
                inTransaction.add(call.getMethod().getName());
            }
            return call.callRealMethod();
        }).when(attachmentStore).delete(anyString());

        confirm(upload.getAttachment().getId());

        assertThat(inTransaction).isEmpty();
        assertThat(attachmentsOf(noteId)).extracting(Attachment::getFileName).containsExactly("t.pdf");
    }

    private void confirm(String attachmentId) {
        rpc.procedure("ConfirmAttachmentUpload").invoke(
                ConfirmAttachmentUploadRequest.newBuilder().setAttachmentId(attachmentId).build());
    }

    private String link(String attachmentId) {
        return ((GetAttachmentUrlResponse) rpc.procedure("GetAttachmentUrl").invoke(
                GetAttachmentUrlRequest.newBuilder().setAttachmentId(attachmentId).build())).getUrl();
    }

    private List<Attachment> attachmentsOf(String noteId) {
        return ((ListAttachmentsResponse) rpc.procedure("ListAttachments").invoke(
                ListAttachmentsRequest.newBuilder().setNoteId(noteId).build())).getAttachmentsList();
    }

    private static ConnectCode code(ThrowingCallable call) {
        return catchThrowableOfType(ConnectException.class, call).code();
    }

    private static HttpResponse<byte[]> send(HttpRequest.Builder request) throws Exception {
        return HttpClient.newHttpClient().send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
    }

    private static int put(String url, byte[] data) throws Exception {
        return send(HttpRequest.newBuilder(URI.create(url)).PUT(HttpRequest.BodyPublishers.ofByteArray(data)))
                .statusCode();
    }

    private static String unsigned(String url) {
        return url.substring(0, url.indexOf('?'));
    }

    private static MinioClient admin() {
        return MinioClient.builder().endpoint(s3Url()).credentials(ACCESS_KEY, SECRET_KEY).build();
    }

    @Test
    void anUploadIsRefusedForBadInputOrWithoutEditAccess() {
        String noteId = createNote();

        assertThat(catchThrowableOfType(ConnectException.class,
                () -> upload(noteId, "image/png", ImageUploadTest.JPEG)).code())
                .isEqualTo(ConnectCode.INVALID_ARGUMENT);
        assertThat(catchThrowableOfType(ConnectException.class,
                () -> upload(noteId, "application/pdf", ImageUploadTest.PNG)).code())
                .isEqualTo(ConnectCode.INVALID_ARGUMENT);

        rpc.procedure("ShareNote").invoke(ShareNoteRequest.newBuilder()
                .setNoteId(noteId)
                .setSubject(ShareSubject.SHARE_SUBJECT_MEMBER)
                .setMemberUserId(OTHER)
                .setPermission(SharePermission.SHARE_PERMISSION_VIEW)
                .build());
        actAs(OTHER);
        assertThat(catchThrowableOfType(ConnectException.class,
                () -> upload(noteId, "image/png", ImageUploadTest.PNG)).code())
                .isEqualTo(ConnectCode.PERMISSION_DENIED);

        actAs("55555555-5555-5555-5555-555555555555");
        assertThat(catchThrowableOfType(ConnectException.class,
                () -> upload(noteId, "image/png", ImageUploadTest.PNG)).code())
                .isEqualTo(ConnectCode.NOT_FOUND);
    }
}
