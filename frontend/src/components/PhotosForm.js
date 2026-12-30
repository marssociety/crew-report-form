import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import SharedHeader from './SharedHeader';
import { buildTemplatePayload } from '../utils/templatePayload';
import './PhotosForm.css';
import { apiFetch } from '../utils/api';
import { dayMonthYear, today } from '../utils/dates';

// The server's own limits. See backend/src/routes/photos.ts
const MAX_PHOTOS = 12;
const MAX_PHOTO_MB = 25;

const PhotosForm = () => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitStatus, setSubmitStatus] = useState(null);
  const [photos, setPhotos] = useState([]);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors }
  } = useForm({
    defaultValues: {
      crewNumber: '',
      position: '',
      reportPreparedBy: '',
      date: today(),
      sol: ''
    }
  });

  const watchedData = watch();

  const handleFileChange = (e) => {
    const files = Array.from(e.target.files);
    e.target.value = ''; // so the same file can be chosen again after it is removed
    const tooLarge = files.filter((file) => file.size > MAX_PHOTO_MB * 1024 * 1024);
    const accepted = files.filter((file) => !tooLarge.includes(file));
    const room = MAX_PHOTOS - photos.length;
    const problems = [];
    if (tooLarge.length) problems.push(`Larger than ${MAX_PHOTO_MB} MB and not added: ${tooLarge.map((file) => file.name).join(', ')}.`);
    if (accepted.length > room) problems.push(`One report can hold at most ${MAX_PHOTOS} photographs.`);
    setSubmitStatus(problems.length ? { type: 'error', message: problems.join(' ') } : null);
    setPhotos((prev) => [...prev, ...accepted.slice(0, room).map((file) => ({ file, caption: '' }))]);
  };

  const updateCaption = (index, caption) => {
    setPhotos((prev) =>
      prev.map((photo, i) => (i === index ? { ...photo, caption } : photo))
    );
  };

  const removePhoto = (index) => {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  const generateEmailSubject = () => {
    const crewNum = watchedData.crewNumber || 'NNN';
    const date = watchedData.date
      ? dayMonthYear(watchedData.date)
      : 'dd-MM-yyyy';
    return `Crew ${crewNum} Photos of the Day ${date}`;
  };

  const generateEmailBody = (data) => {
    const formatDate = (dateStr) => {
      return dateStr ? dayMonthYear(dateStr) : 'dd-MM-yyyy';
    };

    const photoList = photos.length > 0
      ? photos
          .map((p, i) => `  ${i + 1}. ${p.file.name}${p.caption ? ` - ${p.caption}` : ''}`)
          .join('\n')
      : '  (No photos selected)';

    return `Report title: Photos of the Day
Crew #: ${data.crewNumber}
Position: ${data.position}
Report prepared by: ${data.reportPreparedBy}
Date: ${formatDate(data.date)}
Sol: ${data.sol}

Photos (${photos.length} attached):
${photoList}`;
  };

  const onSubmit = async (data) => {
    setIsSubmitting(true);
    setSubmitStatus(null);

    try {
      const apiUrl = process.env.REACT_APP_API_URL || 'http://localhost:3001';

      const report = JSON.stringify(buildTemplatePayload(
        data, 'photos_of_the_day', generateEmailSubject(), generateEmailBody(data)
      ));

      // With photographs, the report goes as a form with files. The browser sets that content type itself.
      let request = { headers: { 'Content-Type': 'application/json' }, body: report };
      if (photos.length > 0) {
        const body = new FormData();
        body.append('report', report);
        body.append('captions', JSON.stringify(photos.map((photo) => photo.caption)));
        photos.forEach((photo) => body.append('photos', photo.file));
        request = { body };
      }

      const response = await apiFetch(`${apiUrl}/api/reports/photos`, { method: 'POST', ...request });
      const answer = await response.json().catch(() => ({}));
      if (response.ok) {
        const count = photos.length;
        setSubmitStatus({
          type: 'success',
          message: count
            ? `Photos submitted successfully! ${count} photograph${count === 1 ? '' : 's'} saved.`
            : 'Photos report submitted successfully!',
        });
      } else {
        setSubmitStatus({
          type: 'error',
          message: answer.message || (response.status === 413
            ? 'These photographs are too large to send together. Send them in two reports.'
            : 'Failed to submit photos'),
        });
      }
    } catch (error) {
      setSubmitStatus({ type: 'error', message: 'Network error. Please try again.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const copyToClipboard = () => {
    const emailContent = `Subject: ${generateEmailSubject()}\n\n${generateEmailBody(watchedData)}`;
    navigator.clipboard.writeText(emailContent);
    alert('Email content copied to clipboard!');
  };

  return (
    <div className="photos-form-container">
      <div className="form-header">
        <h1>Photos of the Day</h1>
        <p>Mars Society Analog Research Station - Daily Photo Submission</p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="photos-form">
        {/* Shared Header */}
        <SharedHeader register={register} errors={errors} />

        {/* Photos of the Day */}
        <section className="form-section">
          <h2>Photos of the Day</h2>

          <div className="form-group">
            <label htmlFor="photoUpload">Select Photos</label>
            <input
              type="file"
              id="photoUpload"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={handleFileChange}
              className="file-input"
            />
            <p className="help-text">JPEG, PNG or WebP. Up to {MAX_PHOTOS} photographs of {MAX_PHOTO_MB} MB each. The originals are kept privately, and nothing is published until it has been reviewed.</p>
          </div>

          {photos.length > 0 && (
            <div className="photo-list">
              <h3>Selected Photos ({photos.length})</h3>
              {photos.map((photo, index) => (
                <div key={index} className="photo-item">
                  <div className="photo-item-info">
                    <span className="photo-filename">{photo.file.name}</span>
                    <span className="photo-size">
                      ({(photo.file.size / 1024).toFixed(1)} KB)
                    </span>
                  </div>
                  <div className="photo-item-caption">
                    <input
                      type="text"
                      placeholder="Add a caption for this photo"
                      aria-label={`Caption for ${photo.file.name}`}
                      value={photo.caption}
                      onChange={(e) => updateCaption(index, e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => removePhoto(index)}
                    className="remove-photo-button"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}

          <p className="handbook-note">
            Follow Handbook requirements (page 31) for photo specifications
          </p>
        </section>

        {/* Email Preview */}
        <section className="form-section email-preview">
          <h2>Email Preview</h2>
          <div className="email-content">
            <div className="email-subject">
              <strong>Subject:</strong> {generateEmailSubject()}
            </div>
            <div className="email-body">
              <pre>{generateEmailBody(watchedData)}</pre>
            </div>
            <button
              type="button"
              onClick={copyToClipboard}
              className="copy-button"
            >
              Copy Email Content
            </button>
          </div>
        </section>

        {/* Submit Section */}
        <section className="form-section submit-section">
          {submitStatus && (
            <div className={`status-message ${submitStatus.type}`}>
              {submitStatus.message}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="submit-button"
          >
            {isSubmitting ? 'Submitting...' : 'Submit Photos'}
          </button>
        </section>
      </form>
    </div>
  );
};

export default PhotosForm;
