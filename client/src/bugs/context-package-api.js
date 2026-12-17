async function request(path, options = {}) {
  const response = await fetch(`/api/context-packages/bugs${path}`, {
    ...options,
    credentials: "same-origin",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...options.headers
    }
  });
  const body = await response.json();
  if (!response.ok) {
    const error = new Error(body?.error?.message ?? "The request failed");
    error.status = response.status;
    error.missingFields = body?.error?.missingFields ?? [];
    throw error;
  }
  return body;
}

function bugPath(bugId, suffix = "") {
  return `/${encodeURIComponent(bugId)}${suffix}`;
}

export const contextPackageApi = {
  get(bugId, options) {
    return request(bugPath(bugId), options);
  },
  create(bugId, options) {
    return request(bugPath(bugId), { ...options, method: "POST" });
  },
  update(bugId, changes, options) {
    return request(bugPath(bugId), {
      ...options,
      method: "PATCH",
      body: JSON.stringify(changes)
    });
  },
  validate(bugId, options) {
    return request(bugPath(bugId, "/validate"), options);
  }
};
