import { useState, useRef } from 'react';
import { IconUpload } from './Icons';
import './DropZone.css';

const ACCEPTED_TYPES =
  '.pdf,.doc,.docx,.xlsx,.csv,.txt,.jpg,.jpeg,.png,.tiff,.webp,.mp3,.wav,.ogg,.mp4,.mpeg,.webm,.mkv,.eml';

export default function DropZone({ onUpload, isUploading, inputRef: externalRef }) {
  const [isDragOver, setIsDragOver] = useState(false);
  const internalRef = useRef(null);
  const fileInputRef = externalRef || internalRef;

  function handleDragOver(e) {
    e.preventDefault();
    setIsDragOver(true);
  }

  function handleDragLeave() {
    setIsDragOver(false);
  }

  function handleDrop(e) {
    e.preventDefault();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0 && !isUploading) onUpload(files);
  }

  function handleTrigger() {
    if (!isUploading) fileInputRef.current?.click();
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleTrigger();
    }
  }

  function handleFileChange(e) {
    const files = Array.from(e.target.files);
    if (files.length > 0) onUpload(files);
    e.target.value = '';
  }

  return (
    <div
      role="button"
      tabIndex={isUploading ? -1 : 0}
      aria-busy={isUploading}
      aria-label="Drop evidence files here or press Enter to browse"
      className={`dropzone ${isDragOver ? 'dropzone-active' : ''} ${isUploading ? 'dropzone-uploading' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={handleTrigger}
      onKeyDown={handleKeyDown}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleFileChange}
        style={{ display: 'none' }}
        accept={ACCEPTED_TYPES}
      />

      <div className="dropzone-left">
        <div className="dropzone-icon-box" aria-hidden="true">
          <IconUpload size={20} />
        </div>
        <div className="dropzone-copy">
          <div className="dropzone-title">
            {isUploading
              ? 'Uploading evidence to local ingestion pipeline...'
              : 'Drop raw evidence files here to ingest'}
          </div>
          <div className="dropzone-sub mono">
            SHA-256 sealed on intake · PDF, DOCX, XLSX, EML, Images, Audio, Video
          </div>
        </div>
      </div>

      <span className="btn btn-sm" aria-hidden="true">
        {isUploading ? 'Uploading...' : 'Browse Files'}
      </span>
    </div>
  );
}
