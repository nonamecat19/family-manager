var authUrl = "http://localhost:8081";
var familyUrl = "http://localhost:8082";

function post(url, body, token) {
  var headers = { "Content-Type": "application/json", "Connect-Protocol-Version": "1" };
  if (token) headers.Authorization = "Bearer " + token;
  var response = http.post(url, { headers: headers, body: JSON.stringify(body) });
  if (response.status < 200 || response.status >= 300) {
    throw new Error("Connect call failed: " + url + " status=" + response.status + " body=" + response.body);
  }
  return json(response.body);
}

function familyIDFromToken(token) {
  var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  var encoded = token.split(".")[1];
  var output = "";
  var buffer = 0;
  var bits = 0;
  for (var i = 0; i < encoded.length; i++) {
    var value = alphabet.indexOf(encoded[i]);
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output += String.fromCharCode((buffer >> bits) & 255);
    }
  }
  return JSON.parse(output).family_id;
}

var owner = post(authUrl + "/auth.v1.AuthService/Login", {
  email: testEmail,
  password: testPassword
});
var familyID = familyIDFromToken(owner.accessToken);
if (!familyID) throw new Error("Test account has no family membership");

var memberEmail = testEmail.replace("@", "+partner@");
var invitation = post(familyUrl + "/family.v1.FamilyService/InviteMember", {
  familyId: familyID,
  email: memberEmail,
  role: "ROLE_MEMBER"
}, owner.accessToken);
post(authUrl + "/auth.v1.AuthService/Register", {
  email: memberEmail,
  password: testPassword,
  name: "Partner"
});
var member = post(authUrl + "/auth.v1.AuthService/Login", {
  email: memberEmail,
  password: testPassword
});
post(familyUrl + "/family.v1.FamilyService/AcceptInvitation", {
  token: invitation.token
}, member.accessToken);
