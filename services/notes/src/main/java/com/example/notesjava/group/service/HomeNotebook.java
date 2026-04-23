package com.example.notesjava.group.service;

import com.example.notesjava.group.domain.Group;
import com.example.notesjava.group.repository.GroupRepository;
import com.example.notesjava.share.domain.Share;
import com.example.notesjava.share.service.ShareService;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Types;
import java.util.Locale;
import java.util.UUID;

@Service
public class HomeNotebook {

    private final NamedParameterJdbcTemplate jdbc;
    private final GroupRepository groups;
    private final ShareService sharing;

    public HomeNotebook(NamedParameterJdbcTemplate jdbc, GroupRepository groups, ShareService sharing) {
        this.jdbc = jdbc;
        this.groups = groups;
        this.sharing = sharing;
    }

    @Transactional
    public void ensure(UUID familyId, UUID userId, String locale) {
        int claimed = jdbc.update("INSERT INTO family_homes (family_id) VALUES (:familyId) ON CONFLICT DO NOTHING",
                new MapSqlParameterSource().addValue("familyId", familyId, Types.OTHER));
        if (claimed == 0) {
            return;
        }
        Group home = groups.saveAndFlush(Group.home(familyId, name(locale), userId));
        sharing.shareNotebook(familyId, home.getId(), null, Share.EDIT, userId);
    }

    public static String locale(String claim, String requested) {
        String fromClaim = known(claim);
        if (!fromClaim.isEmpty()) {
            return fromClaim;
        }
        String fromRequest = known(requested);
        return fromRequest.isEmpty() ? "uk" : fromRequest;
    }

    static String name(String locale) {
        return known(locale).equals("en") ? "Home" : "Дім";
    }

    private static String known(String tag) {
        String language = tag == null ? "" : tag.strip().split("[-_]", 2)[0].toLowerCase(Locale.ROOT);
        return language.equals("en") || language.equals("uk") ? language : "";
    }
}
