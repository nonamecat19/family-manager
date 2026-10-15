function post(url, body, token) {
  var headers = { "Content-Type": "application/json", "Connect-Protocol-Version": "1" };
  if (token) headers.Authorization = "Bearer " + token;
  var response = http.post(url, { headers: headers, body: JSON.stringify(body) });
  if (response.status < 200 || response.status >= 300) {
    throw new Error("Connect call failed: " + url + " status=" + response.status + " body=" + response.body);
  }
  return json(response.body);
}

var owner = post(authBaseUrl + "/auth.v1.AuthService/Login", {
  email: testEmail,
  password: testPassword
});
var created = post(tasksBaseUrl + "/tasks.v1.TasksService/CreateTask", {
  title: taskTitle
}, owner.accessToken);
output.unassignedTaskId = created.task.id;
