export function createContextPackageController({ service }) {
  return {
    async create(request, response, next) {
      try {
        const contextPackage = await service.create(request.params.bugId, request.user);
        response.status(201).json({ contextPackage });
      } catch (error) {
        next(error);
      }
    },

    async get(request, response, next) {
      try {
        response.status(200).json({
          contextPackage: await service.get(request.params.bugId, request.user)
        });
      } catch (error) {
        next(error);
      }
    },

    async update(request, response, next) {
      try {
        response.status(200).json({
          contextPackage: await service.update(
            request.params.bugId,
            request.body,
            request.user
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async validate(request, response, next) {
      try {
        response.status(200).json(await service.validate(request.params.bugId, request.user));
      } catch (error) {
        next(error);
      }
    }
  };
}
