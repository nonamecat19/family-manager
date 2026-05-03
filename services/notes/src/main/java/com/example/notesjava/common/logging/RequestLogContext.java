package com.example.notesjava.common.logging;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.security.Principal;
import java.util.UUID;
import java.util.regex.Pattern;

@Component
public class RequestLogContext implements WebMvcConfigurer, HandlerInterceptor {

    private static final String HEADER = "X-Request-Id";
    private static final String REQUEST_ID = "request_id";
    private static final String USER_ID = "user_id";
    private static final Pattern ACCEPTED = Pattern.compile("[\\x21-\\x7e]{1,64}");

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(this);
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        String id = request.getHeader(HEADER);
        if (id == null || !ACCEPTED.matcher(id).matches()) {
            id = UUID.randomUUID().toString();
        }
        MDC.put(REQUEST_ID, id);
        response.setHeader(HEADER, id);
        Principal principal = request.getUserPrincipal();
        if (principal != null) {
            MDC.put(USER_ID, principal.getName());
        }
        return true;
    }

    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response, Object handler,
                                Exception ex) {
        MDC.remove(REQUEST_ID);
        MDC.remove(USER_ID);
    }
}
