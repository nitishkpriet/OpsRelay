const cookieName = "opsrelay_token";
const oneDay = 24 * 60 * 60 * 1000;

function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV !== "development",
    sameSite: "strict",
    path: "/api/auth",
    maxAge: oneDay
  };
}

export function createAuthController({ service }) {
  const setSession = (response, session, status) => {
    response.cookie(cookieName, session.token, cookieOptions());
    response.status(status).json({ user: session.user });
  };

  return {
    async register(request, response, next) {
      try {
        setSession(response, await service.register(request.body ?? {}), 201);
      } catch (error) {
        next(error);
      }
    },

    async login(request, response, next) {
      try {
        setSession(response, await service.login(request.body ?? {}), 200);
      } catch (error) {
        next(error);
      }
    },

    currentUser(request, response) {
      response.status(200).json({ user: request.user });
    },

    async logout(request, response, next) {
      try {
        await service.revokeSessions(request.user.id);
        const options = cookieOptions();
        delete options.maxAge;
        response.clearCookie(cookieName, options);
        response.status(200).json({ message: "Logged out" });
      } catch (error) {
        next(error);
      }
    }
  };
}
