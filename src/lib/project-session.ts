/**
 * Per-tab project write coordination. The storage adapter must compare the
 * supplied revision and write the next revision in the SAME IndexedDB
 * transaction as the metadata. A BroadcastChannel message or a separate read
 * cannot provide that guarantee.
 */
export class ProjectConflictError extends Error {
  readonly name = "ProjectConflictError";
  constructor(
    readonly projectId: string,
    readonly expectedRevision: number,
    readonly actualRevision: number,
  ) {
    super(
      "This project changed in another tab. Your edits are still open here. Download a project backup or result JSON before loading the saved version.",
    );
  }
}

export class ProjectSessionSupersededError extends Error {
  readonly name = "ProjectSessionSupersededError";
  constructor(readonly projectId: string) {
    super(
      "This save belongs to the project version that was open before reloading.",
    );
  }
}

function validRevision(revision: number): void {
  if (!Number.isSafeInteger(revision) || revision < 0)
    throw new Error("Project revisions must be nonnegative safe integers.");
}

/** Missing revision records are version zero, including pre-migration data. */
export function assertProjectRevision(
  projectId: string,
  expectedRevision: number,
  actualRevision = 0,
): void {
  validRevision(expectedRevision);
  validRevision(actualRevision);
  if (expectedRevision !== actualRevision)
    throw new ProjectConflictError(projectId, expectedRevision, actualRevision);
}

export function nextProjectRevision(revision: number): number {
  validRevision(revision);
  if (revision === Number.MAX_SAFE_INTEGER)
    throw new Error("This project's revision counter is exhausted.");
  return revision + 1;
}

export type ProjectWriteResult<T> = {
  value: T;
  revision: number;
};

export class ProjectSession {
  private revisionValue: number;
  private generation = 0;
  private blocked: Error | null = null;
  private tail: Promise<void> = Promise.resolve();

  constructor(
    readonly projectId: string,
    revision = 0,
  ) {
    validRevision(revision);
    this.revisionValue = revision;
  }

  get revision(): number {
    return this.revisionValue;
  }

  get blockedError(): Error | null {
    return this.blocked;
  }

  /** Check before paid work; the pending result must also be saved before fetch. */
  assertWritable(): void {
    if (this.blocked) throw this.blocked;
  }

  private enqueue<T>(operation: () => Promise<T> | T): Promise<T> {
    const result = this.tail.then(operation);
    // A failed save must not poison the queue or prevent an explicit reload.
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  /**
   * Serializes this tab's writes so overlapping autosave and AI result saves use
   * successive revisions. A cross-tab conflict blocks further writes until an
   * explicit adoptRevision; no snapshot is discarded or automatically reloaded.
   * The adapter must return only after its IndexedDB transaction commits.
   */
  write<T>(
    writer: (expectedRevision: number) => Promise<ProjectWriteResult<T>>,
  ): Promise<T> {
    const generation = this.generation;
    return this.enqueue(async () => {
      if (generation !== this.generation)
        throw new ProjectSessionSupersededError(this.projectId);
      this.assertWritable();
      const expectedRevision = this.revisionValue;
      const nextRevision = nextProjectRevision(expectedRevision);
      let result: ProjectWriteResult<T>;
      try {
        result = await writer(expectedRevision);
      } catch (error) {
        if (error instanceof ProjectConflictError) this.blocked = error;
        throw error;
      }
      if (result.revision !== nextRevision) {
        // The adapter may already have committed. Do not authorize another
        // write using a guessed revision after an invalid adapter response.
        const error = new Error(
          "The save returned an unexpected project revision. Keep your edits open and load the saved version before saving again.",
        );
        this.blocked = error;
        throw error;
      }
      this.revisionValue = result.revision;
      return result.value;
    });
  }

  /**
   * Explicitly adopt the revision read with a freshly loaded project. The caller
   * must replace the editor's content with that loaded snapshot as well; this is
   * never a retry/force-save mechanism for an old snapshot. Dashboard listing
   * must not adopt revisions. Writes submitted while adoption is queued belong
   * to the old editor generation and are rejected rather than silently saved.
   */
  adoptRevision(revision: number): Promise<void> {
    validRevision(revision);
    return this.enqueue(() => {
      this.revisionValue = revision;
      this.blocked = null;
      this.generation++;
    });
  }

  /** Wait for writes already submitted, including failures, before an explicit load. */
  waitForIdle(): Promise<void> {
    return this.tail;
  }
}

const sessions = new Map<string, ProjectSession>();

/** Stable for this tab: new UUIDs start at zero; only explicit loads adopt state. */
export function getProjectSession(projectId: string): ProjectSession {
  let session = sessions.get(projectId);
  if (!session) {
    session = new ProjectSession(projectId);
    sessions.set(projectId, session);
  }
  return session;
}
