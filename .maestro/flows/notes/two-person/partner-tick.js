var response = http.post(NOTES_URL + "/notes.v1.NotesService/ApplyNoteOps", {
  headers: {
    "Content-Type": "application/json",
    "Connect-Protocol-Version": "1",
    Authorization: "Bearer " + PARTNER_TOKEN
  },
  body: JSON.stringify({
    noteId: NOTE_ID,
    ops: [{ opId: OP_ID, setChecked: { blockId: BLOCK_ID, checked: true } }]
  })
});
if (response.status !== 200) {
  throw new Error("the partner's tick answered " + response.status + ": " + response.body);
}
