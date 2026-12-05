import React, { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Upload,
  AlertCircle,
  PenTool,
  Trash2,
} from 'lucide-react';
import type { ChecklistField, ChecklistSection } from '../types';
import { uploadEvidencePhotoDetailed } from '../services/api';

export interface StageChecklistFormProps {
  sections?: ChecklistSection[] | null;
  answers: Record<string, any>;
  onChange: (nextAnswers: Record<string, any>) => void;
  signerName?: string;
  readOnly?: boolean;
  compact?: boolean;
  emptyMessage?: string;
}

export function isChecklistFieldVisible(
  field: ChecklistField,
  answers: Record<string, any>
): boolean {
  if (!field.condition) return true;
  const parentVal = answers[field.condition.dependsOnFieldId];
  return field.condition.operator === 'equals'
    ? parentVal === field.condition.value
    : parentVal !== field.condition.value;
}

export function buildInitialChecklistAnswers(
  sections?: ChecklistSection[] | null
): Record<string, any> {
  const initial: Record<string, any> = {};
  if (!sections) return initial;
  for (const section of sections) {
    for (const field of section.fields || []) {
      if (field.defaultValue !== undefined) {
        initial[field.id] = field.defaultValue;
      }
    }
  }
  return initial;
}

export function validateChecklistAnswers(
  sections: ChecklistSection[] | undefined | null,
  answers: Record<string, any>
): { valid: boolean; missingLabels: string[] } {
  const missingLabels: string[] = [];
  if (!sections || sections.length === 0) {
    return { valid: true, missingLabels };
  }

  for (const section of sections) {
    for (const field of section.fields || []) {
      if (field.type === 'instruction' || !field.required) continue;
      if (!isChecklistFieldVisible(field, answers)) continue;

      const val = answers[field.id];
      const isEmpty =
        val === undefined ||
        val === null ||
        (typeof val === 'string' && val.trim() === '') ||
        (typeof val === 'number' && Number.isNaN(val));

      if (isEmpty) {
        missingLabels.push(field.label);
      }
    }
  }

  return {
    valid: missingLabels.length === 0,
    missingLabels,
  };
}

export const StageChecklistForm: React.FC<StageChecklistFormProps> = ({
  sections,
  answers,
  onChange,
  signerName = 'Inspector',
  readOnly = false,
  compact = false,
  emptyMessage = 'Tahapan ini belum memiliki skema checklist dari Master Template. Tautkan Master Template pada tahapan ini terlebih dahulu.',
}) => {
  const [uploadingFieldId, setUploadingFieldId] = useState<string | null>(null);

  const handleFieldChange = (fieldId: string, value: any) => {
    if (readOnly) return;
    onChange({
      ...answers,
      [fieldId]: value,
    });
  };

  const handlePhotoUpload = async (fieldId: string, file: File) => {
    if (readOnly) return;
    setUploadingFieldId(fieldId);
    try {
      const uploaded = await uploadEvidencePhotoDetailed(file, file.name);
      handleFieldChange(fieldId, uploaded.url);
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          handleFieldChange(fieldId, reader.result);
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setUploadingFieldId(null);
    }
  };

  if (!sections || sections.length === 0) {
    return (
      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start space-x-2">
        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <span>{emptyMessage}</span>
      </div>
    );
  }

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      {sections.map((section, sIdx) => {
        const visibleFields = (section.fields || []).filter((f) =>
          isChecklistFieldVisible(f, answers)
        );
        if (visibleFields.length === 0) return null;

        return (
          <div
            key={section.id || `sec-${sIdx}`}
            className="rounded-lg border border-slate-200 bg-slate-50/60 overflow-hidden"
          >
            <div className="px-3 py-2 bg-slate-100/80 border-b border-slate-200">
              <div className="text-xs font-bold text-slate-900">
                {sIdx + 1}. {section.title}
              </div>
              {section.description && (
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {section.description}
                </p>
              )}
            </div>

            <div className="divide-y divide-slate-200 bg-white">
              {visibleFields.map((field) => {
                const value = answers[field.id];
                const isNumericOutOfSpec =
                  field.type === 'number' &&
                  typeof value === 'number' &&
                  !Number.isNaN(value) &&
                  ((field.minThreshold !== undefined && value < field.minThreshold) ||
                    (field.maxThreshold !== undefined && value > field.maxThreshold));

                return (
                  <div key={field.id} className={compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2'}>
                    {field.type === 'instruction' ? (
                      <div className="bg-amber-50 border border-amber-200/80 rounded-lg p-2.5 text-xs text-amber-950">
                        <span className="font-semibold">{field.label}</span>
                        {field.description && (
                          <p className="mt-1 text-amber-900 text-[11px]">
                            {field.description}
                          </p>
                        )}
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center flex-wrap gap-1.5">
                              <span className="text-xs font-semibold text-slate-900">
                                {field.label}
                              </span>
                              {field.required && (
                                <span className="text-rose-500 font-bold text-xs">*</span>
                              )}
                              {field.inspectionPoint && (
                                <span className="inline-block text-[9px] font-bold px-1.5 py-0.2 rounded bg-slate-900 text-amber-400 font-mono">
                                  ITP:{field.inspectionPoint}
                                </span>
                              )}
                              {field.helpStandard && (
                                <span className="inline-block text-[10px] font-mono text-slate-400">
                                  {field.helpStandard}
                                </span>
                              )}
                            </div>
                            {field.description && (
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {field.description}
                              </p>
                            )}
                            {field.acceptanceCriteria && (
                              <p className="text-[11px] text-amber-800 bg-amber-50/70 px-2 py-1 rounded border border-amber-200/60 mt-1">
                                <strong>Kriteria:</strong> {field.acceptanceCriteria}
                              </p>
                            )}
                          </div>

                          <div className="shrink-0">
                            {field.type === 'pass_fail' && (
                              <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 space-x-1">
                                <button
                                  type="button"
                                  disabled={readOnly}
                                  onClick={() => handleFieldChange(field.id, 'pass')}
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center transition-all ${
                                    value === 'pass'
                                      ? 'bg-emerald-600 text-white shadow-xs'
                                      : 'text-slate-600 hover:text-emerald-700'
                                  }`}
                                >
                                  <CheckCircle2 className="w-3 h-3 mr-1" />
                                  PASS
                                </button>
                                <button
                                  type="button"
                                  disabled={readOnly}
                                  onClick={() => handleFieldChange(field.id, 'fail')}
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center transition-all ${
                                    value === 'fail'
                                      ? 'bg-rose-600 text-white shadow-xs'
                                      : 'text-slate-600 hover:text-rose-700'
                                  }`}
                                >
                                  <XCircle className="w-3 h-3 mr-1" />
                                  FAIL
                                </button>
                                <button
                                  type="button"
                                  disabled={readOnly}
                                  onClick={() => handleFieldChange(field.id, 'na')}
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                                    value === 'na'
                                      ? 'bg-slate-800 text-white'
                                      : 'text-slate-500 hover:text-slate-900'
                                  }`}
                                >
                                  N/A
                                </button>
                              </div>
                            )}

                            {field.type === 'yes_no' && (
                              <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 space-x-1">
                                <button
                                  type="button"
                                  disabled={readOnly}
                                  onClick={() => handleFieldChange(field.id, 'yes')}
                                  className={`px-3 py-1 rounded-md text-[11px] font-bold transition-all ${
                                    value === 'yes'
                                      ? 'bg-slate-900 text-white'
                                      : 'text-slate-600 hover:bg-slate-200'
                                  }`}
                                >
                                  Ya
                                </button>
                                <button
                                  type="button"
                                  disabled={readOnly}
                                  onClick={() => handleFieldChange(field.id, 'no')}
                                  className={`px-3 py-1 rounded-md text-[11px] font-bold transition-all ${
                                    value === 'no'
                                      ? 'bg-slate-900 text-white'
                                      : 'text-slate-600 hover:bg-slate-200'
                                  }`}
                                >
                                  Tidak
                                </button>
                              </div>
                            )}

                            {field.type === 'status_select' && (
                              <div className="flex flex-wrap gap-1">
                                {(field.options || ['Normal', 'Caution', 'Critical']).map(
                                  (opt) => (
                                    <button
                                      key={opt}
                                      type="button"
                                      disabled={readOnly}
                                      onClick={() => handleFieldChange(field.id, opt)}
                                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-all ${
                                        value === opt
                                          ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-xs'
                                          : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                                      }`}
                                    >
                                      {opt}
                                    </button>
                                  )
                                )}
                              </div>
                            )}

                            {field.type === 'number' && (
                              <div className="space-y-1">
                                <div className="flex items-center">
                                  <input
                                    type="number"
                                    disabled={readOnly}
                                    value={value ?? ''}
                                    onChange={(e) =>
                                      handleFieldChange(
                                        field.id,
                                        e.target.value === ''
                                          ? ''
                                          : parseFloat(e.target.value)
                                      )
                                    }
                                    className="border border-slate-300 rounded-l-lg px-2.5 py-1 text-xs w-24 font-mono focus:outline-none focus:ring-1 focus:ring-amber-500"
                                    placeholder="0.00"
                                  />
                                  <span className="bg-slate-100 border border-l-0 border-slate-300 px-2.5 py-1 rounded-r-lg text-[11px] font-mono text-slate-700 font-semibold">
                                    {field.unit || 'val'}
                                  </span>
                                </div>
                                {(field.minThreshold !== undefined ||
                                  field.maxThreshold !== undefined) && (
                                  <div className="text-[10px] font-mono">
                                    <span className="text-slate-500">
                                      {field.minThreshold ?? '−∞'} ..{' '}
                                      {field.maxThreshold ?? '+∞'} {field.unit || ''}
                                    </span>
                                    {typeof value === 'number' && !Number.isNaN(value) && (
                                      <span
                                        className={`ml-1.5 font-bold ${
                                          isNumericOutOfSpec
                                            ? 'text-red-600'
                                            : 'text-emerald-600'
                                        }`}
                                      >
                                        {isNumericOutOfSpec ? 'OUT OF SPEC' : 'IN SPEC'}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            {field.type === 'date' && (
                              <input
                                type="date"
                                disabled={readOnly}
                                value={value || ''}
                                onChange={(e) => handleFieldChange(field.id, e.target.value)}
                                className="border border-slate-300 rounded-lg px-2.5 py-1 text-xs text-slate-800 bg-white"
                              />
                            )}

                            {field.type === 'time' && (
                              <input
                                type="time"
                                disabled={readOnly}
                                value={value || ''}
                                onChange={(e) => handleFieldChange(field.id, e.target.value)}
                                className="border border-slate-300 rounded-lg px-2.5 py-1 text-xs text-slate-800 bg-white"
                              />
                            )}

                            {field.type === 'dropdown' && (
                              <select
                                disabled={readOnly}
                                value={value || ''}
                                onChange={(e) => handleFieldChange(field.id, e.target.value)}
                                className="border border-slate-300 rounded-lg px-2.5 py-1 text-xs text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                              >
                                <option value="">-- Pilih Opsi --</option>
                                {(field.options || []).map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            )}

                            {field.type === 'photo' && (
                              <div className="flex items-center space-x-2">
                                {value ? (
                                  <>
                                    <img
                                      src={value}
                                      alt={field.label}
                                      referrerPolicy="no-referrer"
                                      className="w-12 h-12 object-cover rounded border border-slate-300"
                                    />
                                    {!readOnly && (
                                      <button
                                        type="button"
                                        onClick={() => handleFieldChange(field.id, '')}
                                        className="p-1 rounded text-rose-600 hover:bg-rose-50"
                                        title="Hapus foto"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </>
                                ) : (
                                  <label className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold flex items-center cursor-pointer">
                                    <Upload className="w-3 h-3 mr-1" />
                                    {uploadingFieldId === field.id
                                      ? 'Mengunggah...'
                                      : 'Unggah Foto'}
                                    <input
                                      type="file"
                                      accept="image/*"
                                      capture="environment"
                                      disabled={readOnly || uploadingFieldId === field.id}
                                      className="hidden"
                                      onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) void handlePhotoUpload(field.id, file);
                                      }}
                                    />
                                  </label>
                                )}
                              </div>
                            )}

                            {field.type === 'signature' && (
                              <button
                                type="button"
                                disabled={readOnly}
                                onClick={() =>
                                  handleFieldChange(field.id, `signed_by_${signerName}`)
                                }
                                className={`px-3 py-1 rounded-lg text-[11px] font-semibold border flex items-center space-x-1 transition-all ${
                                  value
                                    ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                                }`}
                              >
                                <PenTool className="w-3 h-3" />
                                <span>{value ? `✓ ${value}` : 'Bubuhkan Paraf'}</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {field.type === 'short_text' && (
                          <input
                            type="text"
                            disabled={readOnly}
                            value={value || ''}
                            onChange={(e) => handleFieldChange(field.id, e.target.value)}
                            className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-amber-500"
                            placeholder="Masukkan jawaban..."
                          />
                        )}

                        {field.type === 'long_text' && (
                          <textarea
                            rows={2}
                            disabled={readOnly}
                            value={value || ''}
                            onChange={(e) => handleFieldChange(field.id, e.target.value)}
                            className="w-full border border-slate-300 rounded-lg p-2 text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-amber-500"
                            placeholder="Masukkan catatan pengamatan..."
                          />
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};
