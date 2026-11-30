import ContentsClient from './ContentsClient'

export default async function CoachContentsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams
  return <ContentsClient initialStatus={status} />
}
