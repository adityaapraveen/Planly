import { useState } from 'react'
import { Upload, FileCheck } from 'lucide-react'
import './FileUpload.css'

export function FileUpload({ onFileSelect, accept = '.pdf', uploading = false }) {
  const [dragging, setDragging] = useState(false)
  const [selectedFile, setSelectedFile] = useState(null)
  const [error, setError] = useState('')
  const hosted = import.meta.env.VITE_VERCEL_HOSTED === 'true'
  const maxMB = hosted ? 4 : 20
  const selectFile = (file) => {
    if (!file) return
    if (file.size > maxMB * 1024 * 1024) {
      setSelectedFile(null)
      setError('Please choose a PDF under ' + maxMB + ' MB.')
      return
    }
    setError('')
    setSelectedFile(file)
    onFileSelect(file)
  }

  const handleDragOver = (e) => {
    e.preventDefault()
    setDragging(true)
  }

  const handleDragLeave = () => {
    setDragging(false)
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    selectFile(e.dataTransfer.files[0])
  }

  const handleChange = (e) => {
    selectFile(e.target.files[0])
  }

  return (
    <div
      className={`file-upload ${dragging ? 'dragging' : ''} ${uploading ? 'uploading' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        type="file"
        accept={accept}
        onChange={handleChange}
        aria-label="Choose PDF drawing"
      />
      <div className="file-upload-icon">
        <Upload size={22} />
      </div>
      <h4>{uploading ? 'Uploading drawing…' : 'Drop a PDF drawing here, or choose a file'}</h4>
      <p>PDF only · Maximum file size {maxMB} MB{hosted && ' · Up to 3 pages · Native text and AI vision'}</p>
      {error && <p role="alert">{error}</p>}
      {selectedFile && (
        <div className="file-upload-selected">
          <FileCheck size={14} />
          {selectedFile.name}
        </div>
      )}
    </div>
  )
}
