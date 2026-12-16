export function errorHandler(error, _request, response, next) {
  if (response.headersSent) {
    next(error);
    return;
  }

  const status =
    Number.isInteger(error.status) && error.status >= 400 && error.status <= 599
      ? error.status
      : 500;
  const message = status >= 500 ? "Internal Server Error" : error.message;

  if (status >= 500) {
    console.error(error);
  }

  response.status(status).json({
    error: {
      message,
      ...(Array.isArray(error.missingFields) ? { missingFields: error.missingFields } : {})
    }
  });
}
