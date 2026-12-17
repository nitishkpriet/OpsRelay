export function createIncidentController({ service }) {
  return {
    async create(request, response, next) {
      try {
        response.status(201).json({
          incident: await service.create(
            request.body,
            request.user,
            request.get("Idempotency-Key")
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async escalate(request, response, next) {
      try {
        response.status(201).json({
          incident: await service.escalate(
            request.params.bugId,
            request.body,
            request.user,
            request.get("Idempotency-Key")
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async getBySourceBug(request, response, next) {
      try {
        response.status(200).json({
          incident: await service.getBySourceBug(request.params.bugId, request.user)
        });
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
        response.status(200).json({
          incident: await service.get(request.params.incidentId, request.user)
        });
      } catch (error) {
        next(error);
      }
    },

    async changeStatus(request, response, next) {
      try {
        response.status(200).json({
          incident: await service.changeStatus(
            request.params.incidentId,
            request.body?.status,
            request.user,
            request.get("Idempotency-Key")
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async reopen(request, response, next) {
      try {
        response.status(200).json({
          incident: await service.reopen(
            request.params.incidentId,
            request.body?.reason,
            request.user,
            request.get("Idempotency-Key")
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async addInvestigationUpdate(request, response, next) {
      try {
        response.status(201).json({
          incident: await service.addInvestigationUpdate(
            request.params.incidentId,
            request.body?.body,
            request.user,
            request.get("Idempotency-Key")
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async listEligibleResponders(request, response, next) {
      try {
        response.status(200).json({
          responders: await service.listEligibleResponders(
            request.params.incidentId,
            request.user
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async addResponder(request, response, next) {
      try {
        response.status(200).json({
          incident: await service.addResponder(
            request.params.incidentId,
            request.body?.responderId,
            request.user,
            request.get("Idempotency-Key")
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async removeResponder(request, response, next) {
      try {
        response.status(200).json({
          incident: await service.removeResponder(
            request.params.incidentId,
            request.params.userId,
            request.user,
            request.get("Idempotency-Key")
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async changeOwner(request, response, next) {
      try {
        response.status(200).json({
          incident: await service.changeOwner(
            request.params.incidentId,
            request.body?.responderId,
            request.user,
            request.get("Idempotency-Key")
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async listTasks(request, response, next) {
      try {
        response.status(200).json({
          tasks: await service.listTasks(request.params.incidentId, request.user)
        });
      } catch (error) {
        next(error);
      }
    },

    async createTask(request, response, next) {
      try {
        response.status(201).json({
          task: await service.createTask(
            request.params.incidentId,
            request.body,
            request.user,
            request.get("Idempotency-Key")
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async updateTask(request, response, next) {
      try {
        response.status(200).json({
          task: await service.updateTask(
            request.params.incidentId,
            request.params.taskId,
            request.body,
            request.user,
            request.get("Idempotency-Key")
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async timeline(request, response, next) {
      try {
        response.status(200).json(
          await service.timeline(request.params.incidentId, request.query, request.user)
        );
      } catch (error) {
        next(error);
      }
    },

    async handovers(request, response, next) {
      try {
        response.status(200).json({
          handovers: await service.handovers(request.params.incidentId, request.user)
        });
      } catch (error) {
        next(error);
      }
    },

    async createHandover(request, response, next) {
      try {
        response.status(201).json({
          handover: await service.createHandover(
            request.params.incidentId,
            request.body,
            request.user,
            request.get("Idempotency-Key")
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async resolutions(request, response, next) {
      try {
        response.status(200).json(
          await service.resolutions(request.params.incidentId, request.user)
        );
      } catch (error) {
        next(error);
      }
    },

    async createResolution(request, response, next) {
      try {
        response.status(201).json({
          resolution: await service.createResolution(
            request.params.incidentId,
            request.body,
            request.user,
            request.get("Idempotency-Key")
          )
        });
      } catch (error) {
        next(error);
      }
    },

    async createVerification(request, response, next) {
      try {
        response.status(201).json({
          verification: await service.createVerification(
            request.params.incidentId,
            request.params.resolutionId,
            request.body,
            request.user,
            request.get("Idempotency-Key")
          )
        });
      } catch (error) {
        next(error);
      }
    }
  };
}
