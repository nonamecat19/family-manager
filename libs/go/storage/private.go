package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

var ErrBucketGrantsAccess = errors.New("storage: the bucket has a policy that grants access")

var grants = regexp.MustCompile(`"Effect"\s*:\s*"Allow"`)

type Private struct {
	data   *minio.Client
	signer *minio.Client
	bucket string

	mu    sync.Mutex
	ready bool
}

func NewPrivate(cfg Config, bucket string) (*Private, error) {
	if strings.TrimSpace(cfg.Endpoint) == "" || strings.TrimSpace(cfg.AccessKey) == "" || strings.TrimSpace(cfg.SecretKey) == "" {
		return nil, fmt.Errorf("storage: endpoint, access key and secret key are required")
	}
	provider := cfg.Provider
	if provider == "" {
		provider = ProviderMinIO
	}
	if provider != ProviderMinIO && provider != ProviderR2 {
		return nil, fmt.Errorf("storage: unknown provider %q (want %q or %q)", provider, ProviderMinIO, ProviderR2)
	}
	r2 := provider == ProviderR2
	if r2 && strings.TrimSpace(cfg.PublicURL) != "" {
		return nil, fmt.Errorf("storage: a private bucket needs no public URL with the %q provider", ProviderR2)
	}
	if strings.TrimSpace(bucket) == "" {
		return nil, fmt.Errorf("storage: a private bucket needs a name")
	}
	region := "us-east-1"
	if r2 {
		region = "auto"
	}
	dataHost, dataSecure, err := endpointOf(cfg.Endpoint, cfg.UseSSL)
	if err != nil {
		return nil, err
	}
	signHost, signSecure := dataHost, dataSecure
	if !r2 && strings.TrimSpace(cfg.PublicURL) != "" {
		signHost, signSecure, err = endpointOf(cfg.PublicURL, cfg.UseSSL)
		if err != nil {
			return nil, err
		}
	}
	data, err := minio.New(dataHost, &minio.Options{
		Creds:        credentials.NewStaticV4(cfg.AccessKey, cfg.SecretKey, ""),
		Secure:       dataSecure,
		Region:       region,
		BucketLookup: minio.BucketLookupPath,
	})
	if err != nil {
		return nil, fmt.Errorf("storage: new client: %w", err)
	}
	signer, err := minio.New(signHost, &minio.Options{
		Creds:        credentials.NewStaticV4(cfg.AccessKey, cfg.SecretKey, ""),
		Secure:       signSecure,
		Region:       region,
		BucketLookup: minio.BucketLookupPath,
	})
	if err != nil {
		return nil, fmt.Errorf("storage: new signing client: %w", err)
	}
	return &Private{data: data, signer: signer, bucket: strings.TrimSpace(bucket), ready: r2}, nil
}

func endpointOf(raw string, useSSL bool) (string, bool, error) {
	trimmed := strings.TrimRight(strings.TrimSpace(raw), "/")
	lower := strings.ToLower(trimmed)
	if !strings.HasPrefix(lower, "http://") && !strings.HasPrefix(lower, "https://") {
		return trimmed, useSSL, nil
	}
	u, err := url.Parse(trimmed)
	if err != nil || u.Host == "" {
		return "", false, fmt.Errorf("storage: %q is not a URL", raw)
	}
	if u.Path != "" || u.RawQuery != "" {
		return "", false, fmt.Errorf("storage: %q must not have a path", raw)
	}
	return u.Host, strings.EqualFold(u.Scheme, "https"), nil
}

func (p *Private) Bucket() string {
	return p.bucket
}

func (p *Private) ensureBucket(ctx context.Context) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.ready {
		return nil
	}
	exists, err := p.data.BucketExists(ctx, p.bucket)
	if err != nil {
		return fmt.Errorf("storage: bucket exists: %w", err)
	}
	if !exists {
		if err := p.data.MakeBucket(ctx, p.bucket, minio.MakeBucketOptions{}); err != nil {
			return fmt.Errorf("storage: make bucket: %w", err)
		}
	}
	policy, err := p.data.GetBucketPolicy(ctx, p.bucket)
	if err != nil {
		return fmt.Errorf("storage: get bucket policy: %w", err)
	}
	if grants.MatchString(policy) {
		return fmt.Errorf("%w: bucket %s is not used and its policy is left as it is", ErrBucketGrantsAccess, p.bucket)
	}
	p.ready = true
	return nil
}

func (p *Private) PresignPut(ctx context.Context, key string, expires time.Duration, size int64) (string, error) {
	if err := p.ensureBucket(ctx); err != nil {
		return "", err
	}
	header := http.Header{}
	header.Set("Content-Length", strconv.FormatInt(size, 10))
	u, err := p.signer.PresignHeader(ctx, http.MethodPut, p.bucket, key, expires, nil, header)
	if err != nil {
		return "", fmt.Errorf("storage: sign: %w", err)
	}
	return u.String(), nil
}

func (p *Private) PresignGet(ctx context.Context, key string, expires time.Duration, contentType, disposition string) (string, error) {
	if err := p.ensureBucket(ctx); err != nil {
		return "", err
	}
	params := url.Values{}
	params.Set("response-content-type", contentType)
	params.Set("response-content-disposition", disposition)
	u, err := p.signer.PresignedGetObject(ctx, p.bucket, key, expires, params)
	if err != nil {
		return "", fmt.Errorf("storage: sign: %w", err)
	}
	return u.String(), nil
}

func (p *Private) Put(ctx context.Context, key string, r io.Reader, size int64, contentType string) error {
	if err := p.ensureBucket(ctx); err != nil {
		return err
	}
	if _, err := p.data.PutObject(ctx, p.bucket, key, r, size, minio.PutObjectOptions{ContentType: contentType}); err != nil {
		return fmt.Errorf("storage: put object: %w", err)
	}
	return nil
}

func (p *Private) Size(ctx context.Context, key string) (int64, bool, error) {
	if err := p.ensureBucket(ctx); err != nil {
		return 0, false, err
	}
	info, err := p.data.StatObject(ctx, p.bucket, key, minio.StatObjectOptions{})
	if err != nil {
		if minio.ToErrorResponse(err).Code == minio.NoSuchKey {
			return 0, false, nil
		}
		return 0, false, fmt.Errorf("storage: stat object: %w", err)
	}
	return info.Size, true, nil
}

func (p *Private) Head(ctx context.Context, key string, n int) ([]byte, error) {
	object, err := p.data.GetObject(ctx, p.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return nil, fmt.Errorf("storage: read object: %w", err)
	}
	defer func() { _ = object.Close() }()
	buf := make([]byte, n)
	read, err := io.ReadFull(object, buf)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return nil, fmt.Errorf("storage: read object: %w", err)
	}
	return buf[:read], nil
}

func (p *Private) Copy(ctx context.Context, from, to string) error {
	_, err := p.data.CopyObject(ctx,
		minio.CopyDestOptions{Bucket: p.bucket, Object: to},
		minio.CopySrcOptions{Bucket: p.bucket, Object: from})
	if err != nil {
		return fmt.Errorf("storage: copy object: %w", err)
	}
	return nil
}

func (p *Private) Delete(ctx context.Context, key string) error {
	if err := p.ensureBucket(ctx); err != nil {
		return err
	}
	if err := p.data.RemoveObject(ctx, p.bucket, key, minio.RemoveObjectOptions{}); err != nil {
		return fmt.Errorf("storage: remove object: %w", err)
	}
	return nil
}
