package com.example.notesjava.member;

import com.google.protobuf.CodedInputStream;
import com.google.protobuf.InvalidProtocolBufferException;
import com.google.protobuf.Timestamp;

import java.io.IOException;
import java.time.Instant;

public record MemberEvent(String familyId, String userId, long revision, Instant occurredAt) {

    private static final int FAMILY_ID = 1;
    private static final int USER_ID = 2;
    private static final int OCCURRED_AT = 4;
    private static final int REVISION = 5;
    private static final int VARINT = 0;
    private static final int LENGTH_DELIMITED = 2;

    public static MemberEvent parse(byte[] payload) throws InvalidProtocolBufferException {
        CodedInputStream in = CodedInputStream.newInstance(payload);
        String familyId = "";
        String userId = "";
        long revision = 0;
        Instant occurredAt = null;
        try {
            for (int tag = in.readTag(); tag != 0; tag = in.readTag()) {
                int field = tag >>> 3;
                int wire = tag & 7;
                if (field == FAMILY_ID && wire == LENGTH_DELIMITED) {
                    familyId = in.readStringRequireUtf8();
                } else if (field == USER_ID && wire == LENGTH_DELIMITED) {
                    userId = in.readStringRequireUtf8();
                } else if (field == OCCURRED_AT && wire == LENGTH_DELIMITED) {
                    Timestamp at = Timestamp.parseFrom(in.readBytes());
                    occurredAt = Instant.ofEpochSecond(at.getSeconds(), at.getNanos());
                } else if (field == REVISION && wire == VARINT) {
                    revision = in.readInt64();
                } else if (!in.skipField(tag)) {
                    break;
                }
            }
        } catch (InvalidProtocolBufferException ex) {
            throw ex;
        } catch (IOException ex) {
            throw new InvalidProtocolBufferException(ex);
        }
        return new MemberEvent(familyId, userId, revision, occurredAt);
    }
}
