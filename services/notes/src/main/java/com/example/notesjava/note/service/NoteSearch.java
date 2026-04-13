package com.example.notesjava.note.service;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

import java.sql.Types;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

@Service
public class NoteSearch {

    private static final int MAX_TERMS = 8;
    private static final int MAX_TERM_LENGTH = 100;
    private static final Pattern SPACES = Pattern.compile("\\s+", Pattern.UNICODE_CHARACTER_CLASS);
    private static final Pattern APOSTROPHES = Pattern.compile("['’ʼ‘′`´]");

    private final NamedParameterJdbcTemplate jdbc;

    public NoteSearch(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Matches(List<Long> byTitle, List<Long> elsewhere) {
    }

    public Matches find(UUID familyId, String query) {
        List<String> terms = terms(query);
        Matches matches = new Matches(new ArrayList<>(), new ArrayList<>());
        if (terms.isEmpty()) {
            return matches;
        }
        MapSqlParameterSource params = new MapSqlParameterSource().addValue("familyId", familyId, Types.OTHER);
        List<String> anywhere = new ArrayList<>();
        List<String> title = new ArrayList<>();
        for (int i = 0; i < terms.size(); i++) {
            params.addValue("term" + i, terms.get(i));
            params.addValue("like" + i, "%" + terms.get(i)
                    .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
            String term = "search_fold(:term" + i + ")";
            String like = "search_fold(:like" + i + ")";
            title.add("(title LIKE " + like + " OR " + term + " <% title)");
            anywhere.add("(document @@ plainto_tsquery('simple', " + term + ")"
                    + " OR title LIKE " + like + " OR body LIKE " + like
                    + " OR " + term + " <% title OR " + term + " <% body)");
        }
        jdbc.getJdbcTemplate().execute("SET LOCAL pg_trgm.word_similarity_threshold = 0.45");
        jdbc.getJdbcTemplate().execute("SET LOCAL enable_seqscan = off");
        jdbc.query("SELECT note_id, in_title FROM (SELECT note_id, family_id, ("
                        + String.join(" AND ", title) + ") AS in_title FROM note_search WHERE "
                        + String.join(" AND ", anywhere) + " OFFSET 0) matched WHERE family_id = :familyId",
                params,
                row -> {
                    (row.getBoolean("in_title") ? matches.byTitle() : matches.elsewhere()).add(row.getLong("note_id"));
                });
        jdbc.getJdbcTemplate().execute("SET LOCAL enable_seqscan = on");
        return matches;
    }

    static List<String> terms(String query) {
        return Arrays.stream(SPACES.split(query.strip()))
                .filter(term -> !APOSTROPHES.matcher(term).replaceAll("").isEmpty())
                .map(term -> term.length() > MAX_TERM_LENGTH ? term.substring(0, MAX_TERM_LENGTH) : term)
                .limit(MAX_TERMS)
                .toList();
    }
}
