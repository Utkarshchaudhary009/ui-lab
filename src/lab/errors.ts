export class LabError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "LabError";
    this.status = status;
  }
}
