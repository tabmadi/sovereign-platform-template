// The part of the Forgejo API objects that desk reads.

export type User = { id: number; login: string; full_name?: string; avatar_url?: string };

export type Team = { id: number; name: string };

export type Label = { id: number; name: string; color: string; description?: string };

export type Milestone = {
  id: number;
  title: string;
  description?: string;
  state: "open" | "closed";
  open_issues: number;
  closed_issues: number;
  due_on: string | null;
};

export type RepoRef = { id?: number; name: string; owner: string; full_name: string };

export type Issue = {
  id: number;
  number: number;
  title: string;
  body: string;
  html_url: string;
  state: "open" | "closed";
  labels: Label[];
  user?: User;
  assignees: User[] | null;
  milestone: Milestone | null;
  due_date: string | null;
  created_at: string;
  updated_at: string;
  pull_request?: unknown;
  repository: RepoRef;
};

export type Comment = {
  id: number;
  body: string;
  user: User;
  created_at: string;
  html_url: string;
};

/** One event of an issue's timeline. Forgejo sends more types, and desk reads these, per DSK-068. */
export type TimelineEvent = {
  id: number;
  type: string;
  user: User | null;
  created_at: string;
  body?: string;
  label?: Label | null;
  assignee?: User | null;
  removed_assignee?: boolean;
  milestone?: Milestone | null;
  old_milestone?: Milestone | null;
  ref_issue?: (Issue & { repository?: RepoRef }) | null;
  ref_commit_sha?: string;
};

export type TrackedTime = {
  id: number;
  created: string;
  /** Seconds. */
  time: number;
  user_name: string;
  issue_id: number;
  issue?: Issue | null;
};

export type Stopwatch = {
  created: string;
  seconds: number;
  issue_index: number;
  issue_title: string;
  repo_owner_name: string;
  repo_name: string;
};

export type Repo = {
  id: number;
  name: string;
  full_name: string;
  has_issues?: boolean;
  archived?: boolean;
};

/** A list read from the forge. `cut` is true when the page limit stopped the read, per DSK-013. */
export type Page<T> = { items: T[]; cut: boolean };
