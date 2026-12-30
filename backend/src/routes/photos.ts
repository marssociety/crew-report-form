import { Request, RequestHandler } from 'express';
import multer, { MulterError } from 'multer';
import { ReportPhoto, ReportRepository } from '../database/reportRepository';
import { PhotoStorageError, photoStorageReady, photoType, storeOriginal } from '../photoStorage';
import { createReportRouter } from './reportRouteFactory';

/**
 * Photos of the Day. A report without photographs arrives as JSON, like every other report.
 * One with photographs arrives as a multipart form with three parts:
 *   report    the same JSON, as text
 *   captions  a JSON list of texts, in the order of the photographs
 *   photos    the files
 * Originals go to private storage first and the report is saved after, so a saved report never
 * points to a missing file. A file left behind by a failed report is private and does no harm.
 */

export const MAX_PHOTOS = 12;
export const MAX_PHOTO_MB = 25;

const reports = new ReportRepository();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: MAX_PHOTOS, fileSize: MAX_PHOTO_MB * 1024 * 1024, fields: 5, fieldSize: 1024 * 1024 },
}).array('photos', MAX_PHOTOS);

const refuse = (message: string) => ({ success: false, message });
const NOT_SAVED = 'The report was not saved.';
const filesOf = (req: Request) => (req.files as Express.Multer.File[] | undefined) ?? [];
/** Browsers send file names as UTF-8. Multer reads them as Latin-1. */
const fileName = (file: Express.Multer.File) => Buffer.from(file.originalname, 'latin1').toString('utf8').replace(/[\x00-\x1f]/g, '').slice(0, 255);

const receive: RequestHandler = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next();
  if (!photoStorageReady()) {
    return void res.status(503).json(refuse(`Photo upload is not available yet. ${NOT_SAVED} Send the photographs by email instead.`));
  }
  upload(req, res, (error: unknown) => {
    if (error) {
      const code = error instanceof MulterError ? error.code : '';
      const why = code === 'LIMIT_FILE_SIZE' ? `Each photograph can be at most ${MAX_PHOTO_MB} MB.`
        : code === 'LIMIT_FILE_COUNT' || code === 'LIMIT_UNEXPECTED_FILE' ? `One report can hold at most ${MAX_PHOTOS} photographs.`
        : 'The photographs could not be read.';
      return void res.status(400).json(refuse(`${why} ${NOT_SAVED}`));
    }
    const files = filesOf(req);
    const wrong = files.filter(file => !photoType(file.buffer)).map(fileName);
    if (wrong.length) {
      return void res.status(400).json(refuse(`Only JPEG, PNG and WebP photographs are accepted. ${NOT_SAVED} Not accepted: ${wrong.join(', ')}`));
    }
    try {
      const report = JSON.parse(String(req.body.report ?? ''));
      const captions: unknown = JSON.parse(String(req.body.captions ?? '[]'));
      if (typeof report !== 'object' || report === null || !Array.isArray(captions)) throw new Error('shape');
      report.role_specific_data = {
        photos: files.map((file, i) => ({
          filename: fileName(file),
          caption: typeof captions[i] === 'string' ? (captions[i] as string).trim().slice(0, 2000) : '',
        })),
      };
      req.body = report;
    } catch {
      return void res.status(400).json(refuse(`The report could not be read. ${NOT_SAVED}`));
    }
    next();
  });
};

export default createReportRouter('photos_of_the_day', 'Photos', {
  receive,
  save: async (input, req) => {
    const files = filesOf(req);
    if (!files.length) return reports.save(input);
    const entries = (input.report_data as { photos: { filename: string; caption: string }[] }).photos;
    const photos: ReportPhoto[] = [];
    for (const [i, file] of files.entries()) photos.push({ ...(await storeOriginal(file.buffer, photoType(file.buffer)!)), ...entries[i] });
    // The same file chosen twice is one photograph
    return reports.saveWithPhotos(input, photos.filter((photo, i) => photos.findIndex(p => p.sha256 === photo.sha256) === i));
  },
  onError: (error, res) => {
    if (!(error instanceof PhotoStorageError)) return false;
    console.error('Error storing a photograph:', error.message);
    res.status(502).json(refuse(`The photographs could not be stored. ${NOT_SAVED} Please try again in a few minutes.`));
    return true;
  },
});
