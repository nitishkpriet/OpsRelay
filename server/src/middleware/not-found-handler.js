export function notFoundHandler(_request, _response, next) {
  const error = new Error("Not Found");
  error.status = 404;
  next(error);
}
