export function createTaskController(service) {
  return {
    list: (req, res) => res.json(service.list(req.query)),
    get: (req, res) => res.json(service.get(req.params.id)),
    create: (req, res) => res.status(201).json(service.create(req.body)),
    update: (req, res) => res.json(service.update(req.params.id, req.body)),
    updateStatus: (req, res) => res.json(service.updateStatus(req.params.id, req.body)),
    remove: (req, res) => {
      service.remove(req.params.id);
      return res.status(204).end();
    },
  };
}
