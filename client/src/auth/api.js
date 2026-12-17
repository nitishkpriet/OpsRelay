async function request(path, options = {}) {
  const response = await fetch(`/api/auth${path}`, {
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

export const authApi = {
  async currentUser() {
    try {
      return (await request("/me")).user;
    } catch (error) {
      if (error.status === 401) return null;
      throw error;
    }
  },
  async login(credentials) {
    return (await request("/login", {
      method: "POST",
      body: JSON.stringify(credentials)
    })).user;
  },
  async register(details) {
    return (await request("/register", {
      method: "POST",
      body: JSON.stringify(details)
    })).user;
  },
  logout() {
    return request("/logout", { method: "POST" });
  }
};
