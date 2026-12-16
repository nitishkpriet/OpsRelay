async function request(path, options = {}) {
  const response = await fetch(`/api/bugs${path}`, {
    ...options,
    credentials: "same-origin",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...options.headers
    }
  });
  const body = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    const error = new Error(body?.error?.message ?? "The request failed");
    error.status = response.status;
    throw error;
  }
  return body;
}

function queryString(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      search.set(key, value);
    }
  }
  const result = search.toString();
  return result ? `?${result}` : "";
}

export const bugApi = {
  list(filters, { signal } = {}) {
    return request(queryString(filters), { signal });
  },
  get(bugId, options) {
    return request(`/${encodeURIComponent(bugId)}`, options);
  },
  create(report) {
    return request("", { method: "POST", body: JSON.stringify(report) });
  },
  update(bugId, changes) {
    return request(`/${encodeURIComponent(bugId)}`, {
      method: "PATCH",
      body: JSON.stringify(changes)
    });
  },
  assign(bugId, assigneeId) {
    return request(`/${encodeURIComponent(bugId)}/assignee`, {
      method: "POST",
      body: JSON.stringify({ assigneeId })
    });
  },
  changeStatus(bugId, status) {
    return request(`/${encodeURIComponent(bugId)}/status`, {
      method: "POST",
      body: JSON.stringify({ status })
    });
  },
  addNote(bugId, body) {
    return request(`/${encodeURIComponent(bugId)}/notes`, {
      method: "POST",
      body: JSON.stringify({ body })
    });
  },
  developers(options) {
    return request("/developers", options);
  }
};
