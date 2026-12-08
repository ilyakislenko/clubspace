import type { ApiTypes } from "@clubspace/api-client"

import { getApiClient } from "./client"

// «Мои разборы» (in the journal): the member's own sparring clips with their
// own notes at moments — self-review, no coach. Only the member sees them;
// a note can go to the journal. Online only.

export type MyReviewClip = ApiTypes.ListMyReviewClipsOutputOutput["items"][number]
export type MyReviewClipDetail = ApiTypes.GetMyReviewClipOutputOutput
export type ReviewNote = MyReviewClipDetail["notes"][number]
export type ReviewNoteInput = ApiTypes.AddMyReviewNoteInput
export type ReviewNotePatch = ApiTypes.UpdateMyReviewNoteInput

const base = (workspaceId: string) => `/workspaces/${workspaceId}/me/review-clips`

export const listMyReviewClips = async (params: { workspaceId: string }) =>
  await getApiClient().request<ApiTypes.ListMyReviewClipsOutputOutput>({
    method: "get",
    url: base(params.workspaceId),
  })

// Creates the clip and signs the upload: PUT the file to `upload.url`, then
// `completeMyReviewClipUpload`.
export const createMyReviewClip = async (params: {
  workspaceId: string
  data: ApiTypes.CreateMyReviewClipInput
}) =>
  await getApiClient().request<
    ApiTypes.CreateMyReviewClipOutputOutput,
    ApiTypes.CreateMyReviewClipInput
  >({ method: "post", url: base(params.workspaceId), data: params.data })

export const completeMyReviewClipUpload = async (params: {
  workspaceId: string
  clipId: string
}) =>
  await getApiClient().request<ApiTypes.CompleteMyReviewClipUploadOutputOutput>({
    method: "post",
    url: `${base(params.workspaceId)}/${params.clipId}/complete`,
  })

export const getMyReviewClip = async (params: { workspaceId: string; clipId: string }) =>
  await getApiClient().request<MyReviewClipDetail>({
    method: "get",
    url: `${base(params.workspaceId)}/${params.clipId}`,
  })

// A signed HLS link (hours long) to the clip, once it's transcoded.
export const getMyReviewClipPlayback = async (params: { workspaceId: string; clipId: string }) =>
  await getApiClient().request<ApiTypes.GetMyReviewClipPlaybackOutputOutput>({
    method: "get",
    url: `${base(params.workspaceId)}/${params.clipId}/playback`,
  })

// Removes the clip, its files and its notes (journal entries made from them stay).
export const deleteMyReviewClip = async (params: { workspaceId: string; clipId: string }) =>
  await getApiClient().request<ApiTypes.DeleteMyReviewClipOutputOutput>({
    method: "delete",
    url: `${base(params.workspaceId)}/${params.clipId}`,
  })

// Every note write answers with the clip and all its notes.
export const addMyReviewNote = async (params: {
  workspaceId: string
  clipId: string
  data: ReviewNoteInput
}) =>
  await getApiClient().request<MyReviewClipDetail, ReviewNoteInput>({
    method: "post",
    url: `${base(params.workspaceId)}/${params.clipId}/notes`,
    data: params.data,
  })

// Only the fields sent change (null clears the type, plan or step).
export const updateMyReviewNote = async (params: {
  workspaceId: string
  clipId: string
  noteId: string
  data: ReviewNotePatch
}) =>
  await getApiClient().request<MyReviewClipDetail, ReviewNotePatch>({
    method: "patch",
    url: `${base(params.workspaceId)}/${params.clipId}/notes/${params.noteId}`,
    data: params.data,
  })

export const deleteMyReviewNote = async (params: {
  workspaceId: string
  clipId: string
  noteId: string
}) =>
  await getApiClient().request<MyReviewClipDetail>({
    method: "delete",
    url: `${base(params.workspaceId)}/${params.clipId}/notes/${params.noteId}`,
  })

// «В дневник»: a journal entry from the note (once — again changes nothing).
export const addMyReviewNoteToJournal = async (params: {
  workspaceId: string
  clipId: string
  noteId: string
}) =>
  await getApiClient().request<MyReviewClipDetail>({
    method: "post",
    url: `${base(params.workspaceId)}/${params.clipId}/notes/${params.noteId}/to-journal`,
  })
