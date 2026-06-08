function post(url, body, token) {
  var headers = { "Content-Type": "application/json", "Connect-Protocol-Version": "1" };
  if (token) headers.Authorization = "Bearer " + token;
  var response = http.post(url, { headers: headers, body: JSON.stringify(body) });
  if (response.status < 200 || response.status >= 300) {
    throw new Error("Connect call failed: " + url + " status=" + response.status + " body=" + response.body);
  }
  return json(response.body);
}

function day(offset) {
  var date = new Date(Date.now() + offset * 86400000);
  var month = String(date.getMonth() + 1);
  var dayOfMonth = String(date.getDate());
  return date.getFullYear() + "-" + (month.length < 2 ? "0" + month : month) + "-" + (dayOfMonth.length < 2 ? "0" + dayOfMonth : dayOfMonth);
}

var owner = post(authBaseUrl + "/auth.v1.AuthService/Login", {
  email: testEmail,
  password: testPassword
});
post(tasksBaseUrl + "/tasks.v1.TasksService/CreateTask", {
  title: "List overdue chore",
  priority: "PRIORITY_URGENT",
  difficulty: "DIFFICULTY_EASY",
  dueOn: day(-3)
}, owner.accessToken);
post(tasksBaseUrl + "/tasks.v1.TasksService/CreateTask", {
  title: "List someday chore",
  priority: "PRIORITY_LOW",
  difficulty: "DIFFICULTY_MEDIUM"
}, owner.accessToken);
