// Express 4 does not catch rejected promises returned by async route handlers.
// Wrap them so an unexpected throw reaches the terminal JSON error handler
// instead of leaving the request unanswered via unhandledRejection.
function asyncHandler(handler) {
  return function wrappedAsyncHandler(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

module.exports = asyncHandler;
