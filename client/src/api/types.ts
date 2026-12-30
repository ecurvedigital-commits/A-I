import type { ColumnKind, EntryStatus, IssueStatus, MemberFlags, Outcome, ProjectCategory, Role, Shape, TaskPriority, TaskStatus, TokenStatus, TransmittalStatus } from '@pims/shared';

export interface Named { _id: string; name: string }
export interface User extends Named { username: string; role: Role; active: boolean }
export interface Me { user: { id: string; name: string; role: Role }; mustChangePassword: boolean; csrfToken: string }
export interface AppInfo { studioName: string; reportBackdateDays: number; coordinatorCheckEnabled: boolean }
export interface ProjectRef extends Named { code: string }
export interface Project extends ProjectRef {
  status: 'ACTIVE' | 'ON_HOLD' | 'CLOSED'; folderPath: string; category?: ProjectCategory; year?: number; serial?: string;
  metadata?: { clientName?: string; location?: string; description?: string }; myFlags: MemberFlags; oversight: boolean;
}
export interface Member { userId: string; name: string; role: Role; active: boolean; flags: MemberFlags }
/** A column of the token sheet. Own columns of the administrator are not "builtIn". */
export interface TokenColumn { _id: string; key: string; name: string; kind: ColumnKind | 'FIXED'; list: string; builtIn: boolean; active: boolean; /** Only administrators get this. */ hiddenFor?: string[] }
export interface Code { _id: string; type: string; code: string; label: string; active: boolean }
export interface Revision { _id: string; revisionLabel: string; issueStatus: IssueStatus; rciCount: number; createdAt: string }
export interface ItemRef { _id: string; number: string; title: string; entryStatus?: EntryStatus }
export interface Item extends ItemRef {
  itemType: string; folder?: string; domainCode: string; classCode: string; entryStatus: EntryStatus; statusReason: string; createdAt: string;
  createdBy: Named; projectId: ProjectRef | string; revision?: Revision;
}
export type FileState = 'OK' | 'CHANGED' | 'MISSING' | 'UNAVAILABLE';
export interface FileLink { _id: string; path: string; sheetId: string; size: number; modifiedAt: string; state: FileState; networkPath: string; nameMatches: boolean }
export interface ReviewRow {
  _id: string; cycleNo: number; outcome: 'OPEN' | 'RETURNED' | 'CHECKED'; createdAt: string; decidedAt: string | null; comment: string;
  submittedBy: Named; reviewerId: Named; registerItemId: ItemRef; revisionId: Revision; projectId: ProjectRef;
}
export interface ItemDetail extends Omit<Item, 'revision'> {
  project: ProjectRef; saveFolder: string; revisions: Revision[]; files: FileLink[]; verifiedBy?: Named;
  numbers: { _id: string; number: string; status: string; createdAt: string }[];
  tasks: { _id: string; title: string; status: TaskStatus; ownerId: Named; draftsmanIds?: string[] }[]; reviews: ReviewRow[];
  can: { remove: boolean; resubmit: boolean; work: boolean; verify: boolean; approve: boolean };
}
export interface Progress { approved: number; total: number }
export interface Task {
  _id: string; taskNo?: string; priority?: TaskPriority; draftsmanIds?: Named[]; progress: Progress; number?: string; folder?: string; title: string; scope: string; workType: string; expectedDeliverable: string; deadline: string | null; status: TaskStatus; statusReason: string;
  ownerId: Named; createdBy: Named; createdAt: string; projectId: ProjectRef; registerItemIds: ItemRef[]; blocked: boolean; overdue: boolean; latestForecast: string | null; delayReason: string;
}
export interface TaskDetail extends Task { tokens: Token[]; can: { own: boolean; decide: boolean; edit: boolean; remove: boolean; addToken: boolean; assignTokens: boolean } }
export interface TokenBase { _id: string; tokenNo: string; title: string; description: string; tokenType?: string; priority?: string; domainCode?: string; disciplineCode?: string; deliverableCode?: string; custom?: Record<string, string>; workNote?: string; images?: { _id: string; name: string }[]; dueDate: string | null; status: TokenStatus; reworkComment: string; /** Created by the person who looks at it. */ own?: boolean; overdue: boolean; createdAt: string }
/** Who approved a token or, before that, who can. */
export interface Approval { approvedBy: Named | null; approvedAt: string | null; approvers: string[] }
export interface Token extends TokenBase, Approval { assignedTo: Named; createdBy: Named; can: { start: boolean; submit: boolean; decide: boolean; complete: boolean; edit: boolean; remove: boolean } }
/** A token of a task in the task list. */
export interface ListedToken extends Pick<TokenBase, '_id' | 'tokenNo' | 'title' | 'status' | 'overdue'>, Approval { assignedTo: Named | null }
export interface ListedTask extends Task { tokens: ListedToken[] }
/** A token in the list for Architects and administrators. */
export interface ProjectToken extends TokenBase { assignedTo: Named | null; taskId: MyToken['taskId']; can: Token['can'] }
export interface MyToken extends TokenBase, Approval { taskId: { _id: string; taskNo: string; title: string; projectId: ProjectRef }; can: { start: boolean; submit: boolean; complete: boolean; edit: boolean } }
export interface EntryFields { hours: number; description: string; outcome: Outcome; hurdle: string; expectedCompletion: string | null; delayReason: string }
export interface Amendment { _id: string; oldValue: Partial<EntryFields> | null; newValue: Partial<EntryFields>; reason: string; by: Named; createdAt: string }
export interface Entry extends EntryFields {
  _id: string; taskId: { _id: string; title: string; deadline: string | null; projectId: ProjectRef; latestForecast?: string | null };
  registerItemId: ItemRef | null; amendments: Amendment[]; date?: string; user?: Named; hurdleResponse: string; hurdleResolvedAt: string | null;
}
export interface Report { date: string; status: 'DRAFT' | 'SUBMITTED'; submittedAt: string | null; entries: Entry[] }
export interface ReportTask { _id: string; title: string; deadline: string | null; status: TaskStatus; projectId: ProjectRef; items: ItemRef[] }
export interface Annotation { _id: string; page: number; shape: Shape; comment: string; position: { x: number; y: number; width: number; height: number } }
export interface ReviewDetail extends ReviewRow {
  file: FileLink; fileState: FileState; lockedCopy: boolean; annotations: Annotation[]; standardsRequired: boolean;
  standardsCheckedAt: string | null; standardsCheckedBy?: Named; standardsComment: string; can: { review: boolean; standardsCheck: boolean; reassign: boolean };
}
export interface MyWork {
  activeTasks: Task[]; pendingTasks: Task[]; submittedTasks: Task[]; submittedReviews: ReviewRow[]; toReview: ReviewRow[]; standards: ReviewRow[];
  registers: Item[]; today: { date: string; status: 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED' }; toVerify: number; hurdles: number;
}
export interface Inbox { unread: number; items: { _id: string; type: string; message: string; link: string; readAt: string | null; createdAt: string }[] }
export type WeeklyTask = Omit<Task, 'overdue' | 'registerItemIds' | 'progress'> & { hours: number; entries: (Omit<Entry, 'taskId'> & { date: string })[] };
export interface Weekly { from: string; to: string; user: Named; totalHours: number; daysReported: number; sections: Record<'completed' | 'ongoing' | 'pending' | 'overdue', WeeklyTask[]> }
export interface Transmittal {
  _id: string; number?: string; projectId: ProjectRef; recipient: string; purpose: string; status: TransmittalStatus; createdBy: Named; approvedBy?: Named; createdAt: string;
  issuedDate: string | null; issueMode?: string; items: { registerItemId: string; revisionId: string; number: string; title: string; revisionLabel: string }[];
  can: { edit: boolean; approve: boolean; publish: boolean; cancel: boolean };
}
export interface Issuable { revisionId: string; revisionLabel: string; number: string; title: string }
export interface Folder { path: string; networkPath: string; entries: { name: string; path: string; folder: boolean; size: number; modifiedAt: string | null }[] }
