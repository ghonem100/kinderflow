/** Public surface of Media (SAD §3.2 rule 1). */
export { MediaModule, MediaWorkerModule } from './media.module.ts';
export { MediaFiles, type Attachment } from './application/media-files.ts';
export {
  MediaOwners,
  type MediaOwnerPolicy,
  type OwnedFile,
  type Sight,
} from './application/media-owners.ts';
export { fileView } from './presentation/views.ts';
