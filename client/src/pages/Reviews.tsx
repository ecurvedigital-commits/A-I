import type { ReviewRow } from '../api/types';
import { Loaded } from '../components/Feedback';
import { showTime } from '../components/format';
import { PageHead, Section } from '../components/Page';
import { StatusChip } from '../components/StatusChip';
import { DataTable, Num, TextLink } from '../components/Table';
import { useApi, useAppInfo, useIsAdmin } from '../hooks/data';

export function ReviewTable({ rows, empty, person }: { rows: ReviewRow[]; empty: string; person: 'reviewer' | 'author' }) {
  return <DataTable rows={rows} rowKey={(r) => r._id} empty={empty} search={(r) => `${r.registerItemId?.number} ${r.registerItemId?.title}`} columns={[
    { head: 'Item', width: 190, cell: (r) => <TextLink to={`/reviews/${r._id}`}><Num>{r.registerItemId?.number}</Num></TextLink> }, { head: 'Title', cell: (r) => r.registerItemId?.title },
    { head: 'Rev.', width: 60, cell: (r) => r.revisionId?.revisionLabel }, { head: 'Cycle', width: 70, cell: (r) => r.cycleNo }, { head: person === 'reviewer' ? 'Reviewer' : 'Sent by', cell: (r) => (person === 'reviewer' ? r.reviewerId : r.submittedBy)?.name },
    { head: 'Sent', width: 140, cell: (r) => showTime(r.createdAt) }, { head: 'Result', width: 140, cell: (r) => <StatusChip status={r.outcome} text={r.outcome === 'OPEN' ? 'Under review' : undefined} /> },
  ]} />;
}
export function Reviews() {
  const info = useAppInfo();
  const admin = useIsAdmin();
  return (
    <Loaded query={useApi<Record<'toReview' | 'submitted' | 'standards', ReviewRow[]>>('/reviews')}>{(d) => (
      <>
        <PageHead title="Reviews" />
        <Section title={admin ? 'Open reviews' : 'Waiting for my review'}><ReviewTable rows={d.toReview} person={admin ? 'reviewer' : 'author'} empty={admin ? 'No reviews are open.' : 'Nothing is waiting for your review.'} /></Section>
        {info?.coordinatorCheckEnabled && <Section title="Standards checks"><ReviewTable rows={d.standards} person="author" empty="No standards checks are waiting for you." /></Section>}
        <Section title={admin ? 'Finished reviews' : 'Sent by me'}><ReviewTable rows={d.submitted} person="reviewer" empty={admin ? 'No reviews are finished yet.' : 'You have not sent anything for review. Open a register item to submit it.'} /></Section>
      </>
    )}</Loaded>
  );
}
