package com.example.notesjava.common.security;

import com.example.notesjava.common.error.ErrorReasons;
import com.example.notesjava.common.error.MissingFamilyException;
import com.example.notesjava.member.MemberRevisions;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Component;

import java.util.UUID;

@Component
public class CallerContext {

    static final String MEMBERSHIP_GENERATION = "membership_generation";

    private final MemberRevisions revisions;

    public CallerContext(MemberRevisions revisions) {
        this.revisions = revisions;
    }

    public Caller require() {
        Jwt jwt = token();
        String userId = jwt.getSubject();
        if (userId == null || userId.isBlank()) {
            throw new MissingFamilyException("The access token carries no subject.");
        }
        UUID familyId = familyId(jwt);
        UUID user = uuidOrNull(userId);
        if (user != null && revisions.ended(familyId, user, generation(jwt))) {
            throw new MissingFamilyException("This family membership has ended; sign in again.",
                    ErrorReasons.MEMBERSHIP_STALE);
        }
        return new Caller(userId, familyId, jwt.getClaimAsString("email"));
    }

    public UUID requireFamilyId() {
        return require().familyId();
    }

    public String locale() {
        return token().getClaimAsString("locale");
    }

    static long generation(Jwt jwt) {
        if (jwt.getClaims().get(MEMBERSHIP_GENERATION) instanceof Number number) {
            double value = number.doubleValue();
            long whole = number.longValue();
            if (value >= 0 && value == (double) whole) {
                return whole;
            }
        }
        return 0;
    }

    private static UUID uuidOrNull(String value) {
        try {
            return UUID.fromString(value);
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private static Jwt token() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (!(authentication instanceof JwtAuthenticationToken jwtAuthentication)) {
            throw new MissingFamilyException("The request carries no verified access token.");
        }
        return jwtAuthentication.getToken();
    }

    private static UUID familyId(Jwt jwt) {
        String claim = jwt.getClaimAsString("family_id");
        if (claim == null || claim.isBlank()) {
            throw new MissingFamilyException("The caller belongs to no family yet.", ErrorReasons.NO_FAMILY);
        }
        try {
            return UUID.fromString(claim);
        } catch (IllegalArgumentException ex) {
            throw new MissingFamilyException("The family_id claim is not a UUID.");
        }
    }
}
