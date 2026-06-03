import { useState, useRef } from 'react';
import './DropZone.css';

export default function DropZone({ onUpload, isUploading }) {
  const [isDragOver, setIsDragOver] = useState(false);
  const inputRef = useRef(null);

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
    if (files.length > 0) onUpload(files);
  }

  function handleClick() {
    inputRef.current?.click();
  }

  function handleFileChange(e) {
    const files = Array.from(e.target.files);
    if (files.length > 0) onUpload(files);
    e.target.value = '';
  }

  return (
    <div
      className={`dropzone ${isDragOver ? 'dropzone-active' : ''} ${isUploading ? 'dropzone-uploading' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={handleClick}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        onChange={handleFileChange}
        style={{ display: 'none' }}
        accept=".pdf,.doc,.docx,.xlsx,.csv,.txt,.jpg,.jpeg,.png,.tiff,.webp,.mp3,.wav,.ogg,.mp4,.mpeg,.webm,.mkv,.eml"
      />

      {isUploading ? (
        <div className="dropzone-content">
          <div className="spinner" style={{ width: 32, height: 32 }}></div>
          <p className="dropzone-title">Uploading...</p>
          <p className="dropzone-subtitle">Files are being sent to the server</p>
        </div>
      ) : (
        <div className="dropzone-content">
          <div className="dropzone-icon">⇪</div>
          <p className="dropzone-title">Drop evidence files here</p>
          <p className="dropzone-subtitle">
            or <span className="text-cyan">click to browse</span> — PDF, Images, Audio, Video, Documents
          </p>
        </div>
      )}
    </div>
  );
}
