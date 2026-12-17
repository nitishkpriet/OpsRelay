export function createBugController({ service }) {
  return {
    async create(request, response, next) {
      try {
        const bug = await service.create(request.body, request.user);
        response.status(201).json({ bug });
      } catch (error) {
        next(error);
      }
    },

    async list(request, response, next) {
      try {
        response.status(200).json(await service.list(request.query, request.user));
      } catch (error) {
        next(error);
      }
    },

    async get(request, response, next) {
      try {
        response.status(200).json({ bug: await service.get(request.params.bugId, request.user) });
      } catch (error) {
        next(error);
      }
    },

    async update(request, response, next) {
      try {
        response.status(200).json({
          bug: await service.update(request.params.bugId, request.body, request.user)
        });
      } catch (error) {
        next(error);
      }
    },

    async assign(request, response, next) {
      try {
        response.status(200).json({
          bug: await service.assign(request.params.bugId, request.body?.assigneeId, request.user)
        });
      } catch (error) {
        next(error);
      }
    },

    async changeStatus(request, response, next) {
      try {
        response.status(200).json({
          bug: await service.changeStatus(
            request.params.bugId,
            request.body?.status,
            request.user
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async addNote(request, response, next) {
      try {
        response.status(201).json({
          bug: await service.addNote(
            request.params.bugId,
            request.body?.body,
            request.user
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async listDevelopers(request, response, next) {
      try {
        response.status(200).json({ developers: await service.listDevelopers(request.user) });
      } catch (error) {
        next(error);
      }
    }
  };
}
