/** A recoverable agent error (bad upstream response, no products, no policy). Not a bug. */
export class ScoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScoutError";
  }
}
