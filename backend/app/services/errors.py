class ServiceError(Exception):
    """Business-rule failure; mapped to HTTP 400 with a readable message."""
    status = 400


class NotFound(ServiceError):
    status = 404


class Conflict(ServiceError):
    status = 409


class UnsupportedOperation(ServiceError):
    status = 422
