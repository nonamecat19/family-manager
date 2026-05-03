package com.example.notesjava.common.logging;

import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.assertj.core.api.Assertions.assertThat;

class RequestLogContextTest {

    private final RequestLogContext context = new RequestLogContext();

    @Test
    void keepsTheCallersRequestIdAndUserForTheLengthOfTheRequest() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-Request-Id", "abc-123");
        request.setUserPrincipal(() -> "user-1");
        MockHttpServletResponse response = new MockHttpServletResponse();

        context.preHandle(request, response, this);

        assertThat(MDC.get("request_id")).isEqualTo("abc-123");
        assertThat(MDC.get("user_id")).isEqualTo("user-1");
        assertThat(response.getHeader("X-Request-Id")).isEqualTo("abc-123");

        context.afterCompletion(request, response, this, null);

        assertThat(MDC.get("request_id")).isNull();
        assertThat(MDC.get("user_id")).isNull();
    }

    @Test
    void replacesAMissingOrUnsafeRequestId() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-Request-Id", "two words\n");
        MockHttpServletResponse response = new MockHttpServletResponse();

        context.preHandle(request, response, this);

        assertThat(response.getHeader("X-Request-Id")).isNotBlank().doesNotContain(" ");
        context.afterCompletion(request, response, this, null);
    }
}
