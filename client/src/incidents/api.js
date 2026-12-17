async function request(path, options = {}) {
  const response = await fetch(`/api/incidents${path}`, {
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
    error.missingFields = body?.error?.missingFields ?? [];
    throw error;
  }
  return body;
}

function incidentPath(incidentId, suffix = "") {
  return `/${encodeURIComponent(incidentId)}${suffix}`;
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

export const incidentApi = {
  list(filters, { signal } = {}) {
    return request(queryString(filters), { signal });
  },
  create(incident) {
    return request("", { method: "POST", body: JSON.stringify(incident) });
  },
  get(incidentId, options) {
    return request(incidentPath(incidentId), options);
  },
  getByBug(bugId, options) {
    return request(`/from-bug/${encodeURIComponent(bugId)}`, options);
  },
  escalate(bugId, incident) {
    return request(`/from-bug/${encodeURIComponent(bugId)}`, {
      method: "POST",
      body: JSON.stringify(incident)
    });
  },
  changeStatus(incidentId, status) {
    return request(incidentPath(incidentId, "/status"), {
      method: "PATCH",
      body: JSON.stringify({ status })
    });
  },
  reopen(incidentId, reason) {
    return request(incidentPath(incidentId, "/reopen"), {
      method: "POST",
      body: JSON.stringify({ reason })
    });
  },
  resolutions(incidentId, options) {
    return request(incidentPath(incidentId, "/resolutions"), options);
  },
  createResolution(incidentId, resolution) {
    return request(incidentPath(incidentId, "/resolutions"), {
      method: "POST",
      body: JSON.stringify(resolution)
    });
  },
  createVerification(incidentId, resolutionId, verification) {
    return request(
      incidentPath(
        incidentId,
        `/resolutions/${encodeURIComponent(resolutionId)}/verifications`
      ),
      {
        method: "POST",
        body: JSON.stringify(verification)
      }
    );
  },
  addInvestigationUpdate(incidentId, body) {
    return request(incidentPath(incidentId, "/updates"), {
      method: "POST",
      body: JSON.stringify({ body })
    });
  },
  eligibleResponders(incidentId, options) {
    return request(incidentPath(incidentId, "/eligible-responders"), options);
  },
  addResponder(incidentId, responderId) {
    return request(incidentPath(incidentId, "/responders"), {
      method: "POST",
      body: JSON.stringify({ responderId })
    });
  },
  removeResponder(incidentId, userId) {
    return request(incidentPath(incidentId, `/responders/${encodeURIComponent(userId)}`), {
      method: "DELETE"
    });
  },
  changeOwner(incidentId, responderId) {
    return request(incidentPath(incidentId, "/owner"), {
      method: "PATCH",
      body: JSON.stringify({ responderId })
    });
  },
  listTasks(incidentId, options) {
    return request(incidentPath(incidentId, "/tasks"), options);
  },
  createTask(incidentId, task) {
    return request(incidentPath(incidentId, "/tasks"), {
      method: "POST",
      body: JSON.stringify(task)
    });
  },
  updateTask(incidentId, taskId, changes) {
    return request(incidentPath(incidentId, `/tasks/${encodeURIComponent(taskId)}`), {
      method: "PATCH",
      body: JSON.stringify(changes)
    });
  },
  timeline(incidentId, params = {}, options = {}) {
    return request(
      `${incidentPath(incidentId, "/timeline")}${queryString(params)}`,
      { ...options, signal: options.signal }
    );
  },
  handovers(incidentId, options) {
    return request(incidentPath(incidentId, "/handovers"), options);
  },
  createHandover(incidentId, handover) {
    return request(incidentPath(incidentId, "/handovers"), {
      method: "POST",
      body: JSON.stringify(handover)
    });
  }
};
