"use client";
import { useActionState } from "react";
import { FileUp } from "lucide-react";
import { uploadResumeAction, type StepState } from "@/app/actions/onboarding";
import { SubmitButton } from "../submit-button";
import { ErrorNote } from "../form-bits";

export function ResumeUpload({ hasResume }: { hasResume: boolean }) {
  const [state, action] = useActionState<StepState, FormData>(uploadResumeAction, {});
  return (
    <form action={action} className="space-y-4">
      <label className="flex min-h-[140px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[20px] border-2 border-dashed border-line bg-card p-6 text-center">
        <FileUp size={28} strokeWidth={1.75} aria-hidden />
        <span className="font-semibold">{hasResume ? "Upload a newer resume" : "Choose your resume"}</span>
        <span className="hint">PDF or DOCX, up to 5 MB</span>
        <input type="file" name="resume" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required className="mt-2 max-w-full text-sm" data-testid="resume-input" />
      </label>
      <ErrorNote error={state.error} />
      <SubmitButton pendingText="Reading your resume..." className="w-full" testId="resume-upload">Upload and read it</SubmitButton>
    </form>
  );
}
