package com.example.notesjava.attachment;

import com.example.notesjava.common.error.StorageUnavailableException;
import com.example.notesjava.image.StorageProperties;
import io.minio.BucketExistsArgs;
import io.minio.CopyObjectArgs;
import io.minio.GetBucketPolicyArgs;
import io.minio.GetObjectArgs;
import io.minio.GetPresignedObjectUrlArgs;
import io.minio.Http;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.RemoveObjectArgs;
import io.minio.Signer;
import io.minio.SourceObject;
import io.minio.StatObjectArgs;
import io.minio.Time;
import io.minio.Utils;
import io.minio.errors.ErrorResponseException;
import okhttp3.HttpUrl;
import okhttp3.Request;
import okhttp3.RequestBody;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.InputStream;
import java.time.Duration;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.Locale;
import java.util.Map;
import java.util.OptionalLong;
import java.util.regex.Pattern;

public class AttachmentStore {

    private static final Logger log = LoggerFactory.getLogger(AttachmentStore.class);

    private static final Pattern GRANTS = Pattern.compile("\"Effect\"\\s*:\\s*\"Allow\"");

    private final MinioClient client;
    private final MinioClient signer;
    private final HttpUrl signingBase;
    private final String accessKey;
    private final String secretKey;
    private final String bucket;
    private final boolean r2;
    private volatile boolean bucketReady;

    public AttachmentStore(StorageProperties properties) {
        if (isBlank(properties.endpoint()) || isBlank(properties.accessKey()) || isBlank(properties.secretKey())) {
            throw new IllegalStateException("storage: endpoint, access key and secret key are required");
        }
        String provider = properties.providerOrDefault();
        if (!StorageProperties.MINIO.equals(provider) && !StorageProperties.R2.equals(provider)) {
            throw new IllegalStateException("storage: unknown provider \"" + provider + "\" (want minio or r2)");
        }
        this.r2 = StorageProperties.R2.equals(provider);
        if (r2 && !isBlank(properties.publicUrl())) {
            throw new IllegalStateException("storage: attachments need a private bucket, so an r2 public URL"
                    + " must not be set");
        }
        this.bucket = properties.attachmentsBucketOrDefault();
        if (!bucket.equals(properties.bucketOrDefault())) {
            log.info("storage: attachments use bucket {}; bucket {} and its policy are left untouched",
                    bucket, properties.bucketOrDefault());
        }
        this.client = client(properties, endpointUrl(properties.endpoint(), properties.useSsl()));
        this.signer = client(properties, signingUrl(properties));
        this.signingBase = HttpUrl.get(signingUrl(properties));
        this.accessKey = properties.accessKey();
        this.secretKey = properties.secretKey();
        this.bucketReady = r2;
    }

    private MinioClient client(StorageProperties properties, String endpoint) {
        return MinioClient.builder()
                .endpoint(endpoint)
                .credentials(properties.accessKey(), properties.secretKey())
                .region(region())
                .build();
    }

    private String region() {
        return r2 ? "auto" : "us-east-1";
    }

    static String signingUrl(StorageProperties properties) {
        boolean r2 = StorageProperties.R2.equals(properties.providerOrDefault());
        if (r2 || isBlank(properties.publicUrl())) {
            return endpointUrl(properties.endpoint(), properties.useSsl());
        }
        String url = properties.publicUrl().trim();
        while (url.endsWith("/")) {
            url = url.substring(0, url.length() - 1);
        }
        return url;
    }

    static String endpointUrl(String endpoint, boolean useSsl) {
        String trimmed = endpoint.trim();
        String lower = trimmed.toLowerCase(Locale.ROOT);
        if (lower.startsWith("http://") || lower.startsWith("https://")) {
            return trimmed;
        }
        return (useSsl ? "https://" : "http://") + trimmed;
    }

    public String uploadUrl(String key, Duration validity, long size) {
        try {
            ensureBucket();
            HttpUrl url = signingBase.newBuilder().addPathSegment(bucket).addPathSegments(key).build();
            Request request = new Request.Builder()
                    .url(url)
                    .method("PUT", RequestBody.create(new byte[0]))
                    .header("Host", Utils.getHostHeader(url))
                    .header("X-Amz-Date", ZonedDateTime.now(ZoneOffset.UTC).format(Time.AMZ_DATE_FORMAT))
                    .header("Content-Length", Long.toString(size))
                    .build();
            return Signer.presignV4(request, region(), accessKey, secretKey,
                    Math.toIntExact(validity.toSeconds())).toString();
        } catch (Exception ex) {
            throw failure("sign", ex);
        }
    }

    public String downloadUrl(String key, String contentType, String disposition, Duration validity) {
        return presigned(Http.Method.GET, key, validity,
                Map.of("response-content-type", contentType, "response-content-disposition", disposition));
    }

    private String presigned(Http.Method method, String key, Duration validity, Map<String, String> query) {
        try {
            ensureBucket();
            return signer.getPresignedObjectUrl(GetPresignedObjectUrlArgs.builder()
                    .method(method)
                    .bucket(bucket)
                    .object(key)
                    .expiry(Math.toIntExact(validity.toSeconds()))
                    .extraQueryParams(query)
                    .build());
        } catch (Exception ex) {
            throw failure("sign", ex);
        }
    }

    public void put(String key, byte[] data, String contentType) {
        try {
            ensureBucket();
            client.putObject(PutObjectArgs.builder()
                    .bucket(bucket)
                    .object(key)
                    .data(data, data.length)
                    .contentType(contentType)
                    .build());
        } catch (Exception ex) {
            throw failure("put object", ex);
        }
    }

    public OptionalLong size(String key) {
        try {
            ensureBucket();
            return OptionalLong.of(client.statObject(StatObjectArgs.builder().bucket(bucket).object(key).build()).size());
        } catch (ErrorResponseException ex) {
            if ("NoSuchKey".equals(ex.errorResponse().code())) {
                return OptionalLong.empty();
            }
            throw failure("stat object", ex);
        } catch (Exception ex) {
            throw failure("stat object", ex);
        }
    }

    public byte[] head(String key, int length) {
        try (InputStream in = client.getObject(GetObjectArgs.builder().bucket(bucket).object(key).build())) {
            return in.readNBytes(length);
        } catch (Exception ex) {
            throw failure("read object", ex);
        }
    }

    public void copy(String from, String to) {
        try {
            client.copyObject(CopyObjectArgs.builder()
                    .bucket(bucket)
                    .object(to)
                    .source(SourceObject.builder().bucket(bucket).object(from).build())
                    .build());
        } catch (Exception ex) {
            throw failure("copy object", ex);
        }
    }

    public void delete(String key) {
        try {
            ensureBucket();
            client.removeObject(RemoveObjectArgs.builder().bucket(bucket).object(key).build());
        } catch (Exception ex) {
            throw failure("remove object", ex);
        }
    }

    private synchronized void ensureBucket() throws Exception {
        if (bucketReady) {
            return;
        }
        if (!client.bucketExists(BucketExistsArgs.builder().bucket(bucket).build())) {
            client.makeBucket(MakeBucketArgs.builder().bucket(bucket).build());
        }
        if (GRANTS.matcher(policy()).find()) {
            String refusal = "storage: bucket " + bucket + " has a policy that grants access, so it is not used"
                    + " for attachments and the policy is left as it is";
            log.error(refusal);
            throw new IllegalStateException(refusal);
        }
        bucketReady = true;
    }

    private String policy() throws Exception {
        try {
            return client.getBucketPolicy(GetBucketPolicyArgs.builder().bucket(bucket).build());
        } catch (ErrorResponseException ex) {
            if ("NoSuchBucketPolicy".equals(ex.errorResponse().code())) {
                return "";
            }
            throw ex;
        }
    }

    private static StorageUnavailableException failure(String action, Exception cause) {
        return new StorageUnavailableException("storage: " + action + ": " + cause.getMessage(), cause);
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
