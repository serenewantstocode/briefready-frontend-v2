import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import EntryExperience from "./EntryExperience.jsx";
import { AuroraBackground } from "./components/ui/aurora-background.jsx";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle, ArrowLeft, ArrowRight, ArrowUpRight, Bell,
  Check, CheckCheck, ChevronDown, CircleHelp, ClipboardList,
  FileCheck2, FileText, FolderKanban, LayoutDashboard,
  LoaderCircle, LogOut, Menu, MessageCircle, MoreHorizontal, PanelLeftClose, PanelLeftOpen,
  Plus, Search, Settings, ShieldCheck, Sparkles, X
} from "lucide-react";

const PROJECTS_STORAGE_KEY = "briefready-projects";
const SETTINGS_STORAGE_KEY = "briefready-settings";
const ANALYSIS_API_URL = import.meta.env.VITE_ANALYSIS_API_URL;
const ANALYSIS_STATUSES = ["Confirmed", "Unclear", "Missing"];
const BRIEF_FORMAT_OPTIONS = ["Detailed", "Executive summary"];
const APP_PAGES = new Set([
  "landing", "login", "signup", "dashboard", "projects", "create", "request",
  "overview", "analysis", "initialDraft", "questions", "client", "brief", "settings", "help",
]);

function getInitialPage() {
  const route = window.location.hash.slice(1);
  return APP_PAGES.has(route) ? route : "landing";
}

function createProjectId() {
  return globalThis.crypto?.randomUUID?.() || `brief-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function parseAnalysisResponse(payload) {
  if (!payload || !Array.isArray(payload.findings)) {
    throw new Error("The analysis response must include a findings array.");
  }

  const findings = payload.findings.map((finding, index) => {
    if (
      !finding ||
      typeof finding.title !== "string" ||
      !finding.title.trim() ||
      typeof finding.explanation !== "string" ||
      !finding.explanation.trim() ||
      !ANALYSIS_STATUSES.includes(finding.status) ||
      (finding.evidence !== undefined && typeof finding.evidence !== "string")
    ) {
      throw new Error(`Analysis finding ${index + 1} has an invalid format.`);
    }

    return {
      id: finding.id ?? index,
      title: finding.title,
      detail: finding.explanation,
      status: finding.status,
      evidence: finding.evidence || "",
    };
  });

  const readText = (key) => {
    const value = payload[key];
    if (value === undefined) return "";
    if (typeof value !== "string") throw new Error(`Analysis field "${key}" must be a string.`);
    return value;
  };
  const readTextList = (key) => {
    const value = payload[key];
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      throw new Error(`Analysis field "${key}" must be an array of strings.`);
    }
    return value.filter((item) => item.trim());
  };
  const readOptionalText = (key) => readText(key);

  return {
    findings,
    briefData: {
      description: readText("projectDescription"),
      objectives: readTextList("objectives"),
      scope: readTextList("scopeOfWork"),
      deliverables: readTextList("deliverables"),
      timeline: readText("timeline"),
      budget: readText("budget"),
      resources: readTextList("resources"),
      constraints: readTextList("constraints"),
      targetAudience: readOptionalText("targetAudience"),
      platform: readOptionalText("platform"),
      technicalRequirements: readTextList("technicalRequirements"),
    },
  };
}

function getQuestionCategory(finding) {
  const text = `${finding.title} ${finding.detail}`.toLowerCase();
  if (/timeline|deadline|launch|schedule|date/.test(text)) return "Timeline";
  if (/budget|cost|price|fee|spend/.test(text)) return "Budget";
  if (/design|brand|visual|style|colour|color|layout/.test(text)) return "Design";
  if (/content|copy|text|image|photo|product description/.test(text)) return "Content";
  if (/technical|platform|hosting|integration|security|responsive|browser|technology/.test(text)) return "Technical Requirements";
  return "Functionality";
}

function questionsFromFindings(findings) {
  return findings
    .filter((finding) => finding.status === "Unclear" || finding.status === "Missing")
    .map((finding) => ({
      id: `analysis-${finding.id}`,
      sourceFindingId: finding.id,
      source: "analysis",
      text: `Could you share more details about ${finding.title.toLowerCase()}?`,
      sourceFindingTitle: finding.title,
      category: getQuestionCategory(finding),
      rationale: finding.detail,
      answer: "",
      responseStatus: "Pending",
      sent: false,
    }));
}

function hasQuestionAnswer(question) {
  return Boolean(question.text?.trim() && question.answer?.trim());
}

function getQuestionStatus(question) {
  return question.responseStatus === "Answered" ? "Answered" : "Pending";
}

function clarificationSelectionSignature(questions) {
  return JSON.stringify(questions.map(({ id, text, category, needsFurtherClarification }) => ({
    id, text, category, needsFurtherClarification: Boolean(needsFurtherClarification),
  })));
}

function answeredResponseSignature(questions) {
  return JSON.stringify(questions
    .filter((question) => getQuestionStatus(question) === "Answered" && question.answer?.trim())
    .map(({ id, answer }) => ({ id: String(id), answer }))
    .sort((left, right) => left.id.localeCompare(right.id)));
}

function hasUnanalysedAnswers(project, questions) {
  return Array.isArray(project?.analysis) &&
    (project.analysisAnswerSignature || "[]") !== answeredResponseSignature(questions);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function documentList(items, emptyMessage = "Not provided in the available project data.") {
  return items.length
    ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
    : `<p class="document-muted">${escapeHtml(emptyMessage)}</p>`;
}

function initialDraftList(name, items, emptyMessage) {
  return items?.length
    ? `<ul data-document-list="${name}">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
    : `<ul data-document-list="${name}"></ul><p class="document-muted">${escapeHtml(emptyMessage)}</p>`;
}

function requirementDocumentList(findings, statuses, preferences = {}) {
  const showStatuses = preferences.showRequirementStatuses !== false;
  const showSourceQuotes = preferences.showSourceQuotes !== false;
  const items = findings.filter((finding) => statuses.includes(finding.status));
  return items.length
    ? `<div class="document-requirements">${items.map((finding) => `<div class="document-requirement" data-finding-id="${escapeHtml(finding.id)}">
        <strong><span data-finding-title>${escapeHtml(finding.title)}</span> ${showStatuses ? `<span class="document-status" data-finding-status>${escapeHtml(finding.status)}</span>` : ""}</strong>
        <p data-finding-detail>${escapeHtml(finding.detail)}</p>
        ${showSourceQuotes && finding.evidence ? `<blockquote data-finding-evidence>${escapeHtml(finding.evidence)}</blockquote>` : ""}
      </div>`).join("")}</div>`
    : `<p class="document-muted">No ${statuses.map((status) => status.toLowerCase()).join(" or ")} requirements were returned by the analysis.</p>`;
}

function questionDocumentList(questions, { includeAnswers = false, includeCustom = true } = {}) {
  const visibleQuestions = includeCustom ? questions : questions.filter((question) => question.source === "analysis");
  return visibleQuestions.length
    ? `<div class="document-question-list" data-question-list>${visibleQuestions.map((question, index) => `<div class="document-question" data-question-id="${escapeHtml(question.id)}">
        <strong>Question ${String(index + 1).padStart(2, "0")} · <span data-question-category>${escapeHtml(question.category || "Functionality")}</span>${question.source === "custom" ? " · Custom" : ""}</strong>
        <p data-question-text>${escapeHtml(question.text || "Question not written yet.")}</p>
        <p class="document-muted">Related requirement: ${escapeHtml(question.sourceFindingTitle || "Custom question")}</p>
        <p class="document-muted">Why this needs to be asked: <span data-question-rationale>${escapeHtml(question.rationale || "Reason not provided.")}</span></p>
        ${includeAnswers ? `<p><strong>Response status:</strong> <span data-question-status>${escapeHtml(getQuestionStatus(question))}</span></p>
        <p><strong>Client answer:</strong></p><p data-question-answer>${escapeHtml(question.answer || "No client response recorded yet.")}</p>` : ""}
      </div>`).join("")}</div>`
    : `<p class="document-muted">No clarification questions were generated from the available analysis.</p>`;
}

function getConfirmedAnalysisValue(requirements, pattern) {
  const finding = requirements.find((item) => item.status === "Confirmed" && pattern.test(`${item.title} ${item.detail}`));
  return finding?.evidence?.trim() || "";
}

function getCategoryResponse(questions, category) {
  return questions.find((question) => question.category === category && hasQuestionAnswer(question));
}

function getUnclearAnalysisEvidence(requirements, pattern) {
  const finding = requirements.find((item) => item.status !== "Confirmed" && pattern.test(`${item.title} ${item.detail}`));
  return finding?.evidence?.trim() || "";
}

function missingBriefFields(briefData, requirements, questions = []) {
  const missing = [];
  if (!briefData.description?.trim()) missing.push("A project overview has not been returned by the analysis.");
  if (!briefData.objectives?.length) missing.push("Project objectives have not been provided or confirmed.");
  if (!briefData.scope?.length && !requirements.some((finding) => finding.status === "Confirmed")) missing.push("Scope of work has not been provided or confirmed.");
  if (!briefData.deliverables?.length) missing.push("Expected deliverables have not been provided or confirmed.");
  if (!briefData.targetAudience?.trim()) missing.push("Target audience has not been specified.");
  if (!briefData.platform?.trim()) missing.push("Target platform has not been specified.");
  if (!briefData.technicalRequirements?.length) missing.push("Technical requirements have not been specified.");
  if (!briefData.timeline?.trim() && !getConfirmedAnalysisValue(requirements, /timeline|deadline|launch|schedule|date/i) && !getUnclearAnalysisEvidence(requirements, /timeline|deadline|launch|schedule|date/i) && !getCategoryResponse(questions, "Timeline")) missing.push("Timeline or deadline was not provided or confirmed.");
  if (!briefData.budget?.trim() && !getConfirmedAnalysisValue(requirements, /budget|cost|price|fee|spend/i) && !getCategoryResponse(questions, "Budget")) missing.push("Budget or commercial details were not provided or confirmed.");
  return missing;
}

function unresolvedDocumentItems(requirements, questions, briefData) {
  const items = requirements
    .filter((finding) => finding.status !== "Confirmed")
    .map((finding) => `<li data-live-finding-id="${escapeHtml(finding.id)}"><strong>${escapeHtml(finding.title)}</strong> — ${escapeHtml(finding.detail)}</li>`);
  questions.forEach((question) => {
    const response = hasQuestionAnswer(question)
      ? `Client response received — unverified: ${question.answer}`
      : getQuestionStatus(question);
    items.push(`<li data-live-question-id="${escapeHtml(question.id)}"><strong>${escapeHtml(question.text || "Question not written yet.")}</strong> — ${escapeHtml(response)}</li>`);
  });
  missingBriefFields(briefData, requirements, questions).forEach((item) => {
    const field = /overview/i.test(item) ? "overview"
      : /objectives/i.test(item) ? "objectives"
        : /scope of work/i.test(item) ? "scope"
          : /deliverables/i.test(item) ? "deliverables"
            : /target audience/i.test(item) ? "targetAudience"
              : /target platform/i.test(item) ? "platform"
                : /technical requirements/i.test(item) ? "technicalRequirements"
                  : /timeline/i.test(item) ? "timeline"
                    : /budget|commercial/i.test(item) ? "budget" : "other";
    items.push(`<li data-live-missing-field="${field}">${escapeHtml(item)}</li>`);
  });
  return `<div data-live-confirmations>${items.length ? `<ul>${items.join("")}</ul>` : "<p>No unresolved items were identified in the available project data.</p>"}</div>`;
}

function updatedRequirementResponses(requirement, questions) {
  const related = questions.filter((question) => question.sourceFindingId === requirement.id);
  if (!related.length) return `<p class="document-muted">This finding remains unresolved until it is agreed with the client.</p>`;
  return related.map((question) => hasQuestionAnswer(question)
    ? `<p data-live-response="${escapeHtml(question.id)}"><strong>Recorded client response (${escapeHtml(getQuestionStatus(question))}):</strong> ${escapeHtml(question.answer)}</p>`
    : `<p class="document-muted" data-live-no-response="${escapeHtml(question.id)}">Clarification status: ${escapeHtml(getQuestionStatus(question))}; no client answer has been recorded.</p>`
  ).join("") + (related.some(hasQuestionAnswer)
    ? `<p class="document-muted">A response is recorded as provided; it has not been automatically treated as confirmation.</p>`
    : `<p class="document-muted">This finding remains unresolved until it is agreed with the client.</p>`);
}

function updatedRequirementList(requirements, questions, preferences = {}) {
  const unresolved = requirements.filter((finding) => finding.status !== "Confirmed");
  return unresolved.length
    ? `<div class="document-requirements document-updated-requirements">${unresolved.map((finding) => `<div class="document-requirement" data-finding-id="${escapeHtml(finding.id)}">
        <strong><span data-finding-title>${escapeHtml(finding.title)}</span> ${preferences.showRequirementStatuses !== false ? `<span class="document-status" data-finding-status>${questions.some((question) => question.sourceFindingId === finding.id && hasQuestionAnswer(question)) ? "Response received · unverified" : `Still ${escapeHtml(finding.status)}`}</span>` : ""}</strong>
        <p data-finding-detail>${escapeHtml(finding.detail)}</p><div data-live-responses>${updatedRequirementResponses(finding, questions)}</div>
      </div>`).join("")}</div>`
    : `<p class="document-muted">No unclear or missing requirements were returned by the initial analysis.</p>`;
}

function pendingClarificationList(questions) {
  const pending = questions.filter((question) => getQuestionStatus(question) !== "Answered");
  return pending.length
    ? `<ul data-live-pending>${pending.map((question) => `<li data-live-question-id="${escapeHtml(question.id)}">${escapeHtml(question.text || "Question not written yet.")} — ${escapeHtml(getQuestionStatus(question))}</li>`).join("")}</ul>`
    : `<p data-live-pending>No clarification questions are currently pending.</p>`;
}

function createInitialDraftHtml(project, requirements, questions, deliverables, preferences = {}) {
  const data = project?.briefData || {};
  const date = project?.createdAt ? new Date(project.createdAt).toLocaleDateString() : "Not provided";
  const timeline = data.timeline?.trim() || getConfirmedAnalysisValue(requirements, /timeline|deadline|launch|schedule|date/i);
  const unclearTimeline = getUnclearAnalysisEvidence(requirements, /timeline|deadline|launch|schedule|date/i);
  const budget = data.budget?.trim() || getConfirmedAnalysisValue(requirements, /budget|cost|price|fee|spend/i);
  const scope = data.scope || [];
  return `<div class="initial-draft-page initial-draft-page-one">
      <header class="document-top"><div class="document-brand">BRIEF<span>READY</span></div><span>INITIAL PROJECT DRAFT</span></header>
      <h1 data-project-field="name">${escapeHtml(project?.name || "Project brief")}</h1>
      <p class="document-subtitle">Prepared from the original client request</p>
      <div class="document-rule"></div>
      <h2>Project Information</h2><table><tbody><tr><th>Client</th><td data-project-field="client">${escapeHtml(project?.client || "Not provided")}</td></tr><tr><th>Date</th><td>${escapeHtml(date)}</td></tr></tbody></table>
      <h2>Original Client Message</h2><p class="document-source">${escapeHtml(project?.request || "No original client message is available.")}</p>
      <h2>Project Overview</h2><p data-document-field="overview">${escapeHtml(data.description?.trim() || "No project overview was returned by the available analysis.")}</p>
      <h2>Confirmed Requirements</h2>${requirementDocumentList(requirements, ["Confirmed"], preferences)}
    </div>
    <div class="initial-draft-page initial-draft-page-two">
      <h2>Unclear Requirements</h2>${requirementDocumentList(requirements, ["Unclear"], preferences)}
      <h2>Missing Information</h2>${requirementDocumentList(requirements, ["Missing"], preferences)}
      <h2>Project Objectives</h2>${initialDraftList("objectives", data.objectives || [], "No objectives were returned by the available analysis.")}
      <h2>Scope of Work</h2>${scope.length ? `<ul data-document-list="scope">${scope.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : `<ul data-document-list="scope"></ul><p class="document-muted">No scope items were returned by the available analysis.</p>`}
      <h2>Expected Deliverables</h2>${deliverables.length ? `<ul class="document-checklist" data-document-list="deliverables">${deliverables.map((item) => `<li data-deliverable-id="${escapeHtml(item.id)}" data-deliverable-source="${escapeHtml(item.source || "custom")}"><input type="checkbox"${item.completed ? " checked" : ""}> <span data-deliverable-title>${escapeHtml(item.title || "Add a deliverable")}</span></li>`).join("")}</ul>` : `<ul class="document-checklist" data-document-list="deliverables"></ul><p class="document-muted">No deliverables were returned by the available analysis.</p>`}
      <h2>Audience and Platform</h2><table><tbody><tr><th>Target audience</th><td data-document-field="targetAudience">${escapeHtml(data.targetAudience?.trim() || "Not provided — to be confirmed.")}</td></tr><tr><th>Platform</th><td data-document-field="platform">${escapeHtml(data.platform?.trim() || "Not provided — to be confirmed.")}</td></tr></tbody></table>
      <h2>Technical Requirements</h2>${initialDraftList("technicalRequirements", data.technicalRequirements || [], "No technical requirements were returned by the available analysis.")}
      <h2>Constraints</h2>${initialDraftList("constraints", data.constraints || [], "No constraints were returned by the available analysis.")}
      <h2>Resources</h2>${initialDraftList("resources", data.resources || [], "No resources were returned by the available analysis.")}
      <h2>Timeline and Milestones</h2><p data-document-field="timeline">${escapeHtml(timeline || (unclearTimeline ? `Needs clarification: ${unclearTimeline}` : "Not provided — to be confirmed."))}</p>
      <h2>Budget and Commercial Details</h2><p data-document-field="budget">${escapeHtml(budget || "Not provided — to be confirmed.")}</p>
      <h2>Clarification Questions</h2>${questionDocumentList(questions, { includeAnswers: false })}
      <footer class="document-signoff"><span>BRIEFREADY / INITIAL DRAFT</span><span>EDIT AND SAVE BEFORE SHARING</span></footer>
    </div>`;
}

function normalizeInitialDraftStructure(html) {
  const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
  const body = parsed.body;

  body.querySelectorAll("tr").forEach((row) => {
    if (row.querySelector("th")?.textContent.trim().toLowerCase() === "project") row.remove();
  });

  body.querySelectorAll("h2").forEach((heading) => {
    if (heading.textContent.trim().toLowerCase() !== "to be confirmed") return;
    const confirmationList = heading.nextElementSibling;
    heading.remove();
    if (confirmationList?.hasAttribute("data-live-confirmations")) confirmationList.remove();
  });

  const scopeHeading = Array.from(body.querySelectorAll("h2")).find((heading) => heading.textContent.trim().toLowerCase() === "scope of work");
  const repeatedScope = Array.from(scopeHeading?.parentElement?.querySelectorAll("p strong") || [])
    .find((element) => element.textContent.trim().toLowerCase() === "scope still needing clarification:");
  if (repeatedScope) {
    const repeatedList = repeatedScope.closest("p")?.nextElementSibling;
    repeatedScope.closest("p")?.remove();
    if (repeatedList?.tagName === "UL") repeatedList.remove();
  }

  // Drafts saved by this version already contain page wrappers. Flatten them
  // before splitting so repeated saves keep the two-page structure stable.
  Array.from(body.querySelectorAll(":scope > .initial-draft-page")).forEach((page) => {
    page.replaceWith(...Array.from(page.childNodes));
  });
  body.querySelectorAll(".initial-draft-section, .initial-draft-section-content").forEach((section) => {
    section.replaceWith(...Array.from(section.childNodes));
  });
  const nodes = Array.from(body.childNodes);
  const pageOne = parsed.createElement("div");
  pageOne.className = "initial-draft-page initial-draft-page-one";
  const pageTwo = parsed.createElement("div");
  pageTwo.className = "initial-draft-page initial-draft-page-two";
  const pageTwoStarts = new Set(["unclear requirements", "missing information", "project objectives", "scope of work", "expected deliverables"]);
  let isPageTwo = false;
  nodes.forEach((node) => {
    if (node.nodeType === 1 && node.tagName === "H2" && pageTwoStarts.has(node.textContent.trim().toLowerCase())) isPageTwo = true;
    (isPageTwo ? pageTwo : pageOne).appendChild(node);
  });
  [pageOne, pageTwo].forEach((page) => {
    const pageNodes = Array.from(page.childNodes);
    let sectionContent = null;
    pageNodes.forEach((node) => {
      if (node.nodeType === 1 && node.tagName === "H2") {
        const section = parsed.createElement("div");
        section.className = "initial-draft-section";
        const content = parsed.createElement("div");
        content.className = "initial-draft-section-content";
        page.insertBefore(section, node);
        section.appendChild(node);
        section.appendChild(content);
        sectionContent = content;
        return;
      }
      if (node.nodeType === 1 && node.tagName === "FOOTER") {
        sectionContent = null;
      }
      if (sectionContent) sectionContent.appendChild(node);
    });
  });
  body.replaceChildren(pageOne, pageTwo);
  return sanitizeDocumentHtml(body.innerHTML);
}

function createFinalDraftHtml(project, requirements, questions, deliverables, preferences = {}) {
  const data = project?.initialDraft?.data || project?.briefData || {};
  const projectName = project?.name || "Project brief";
  const clientName = project?.client && !["Client not specified", "New client"].includes(project.client) ? project.client : "";
  const selectedQuestions = questions.filter((question) => question.needsFurtherClarification);
  const clarificationHtml = selectedQuestions.length
    ? `<ul class="document-selected-questions">${selectedQuestions.map((question) => `<li><strong>${escapeHtml(question.category || "Functionality")}:</strong> ${escapeHtml(question.text || "Question not written yet.")}</li>`).join("")}</ul>`
    : `<p class="document-muted">No questions were selected for further clarification.</p>`;
  const projectInformation = `<table><tbody><tr><th>Project Name</th><td>${escapeHtml(projectName)}</td></tr>${clientName ? `<tr><th>Client Name</th><td>${escapeHtml(clientName)}</td></tr>` : ""}</tbody></table>`;
  const requirementsHtml = ANALYSIS_STATUSES.map((status) => `<h3>${status === "Missing" ? "Missing Information" : `${status} Requirements`}</h3>${requirementDocumentList(requirements, [status], preferences)}`).join("");
  return `<header class="document-top"><div class="document-brand">BRIEF<span>READY</span></div><span>FINAL PROJECT BRIEF</span></header>
    <h1>${escapeHtml(projectName)}</h1>
    <h2>Project Information</h2>${projectInformation}
    <h3>Project Overview</h3><p>${escapeHtml(data.overview?.trim() || data.description?.trim() || "No project overview was returned by the available analysis.")}</p>
    <h2>Original Client Message</h2><p class="document-source">${escapeHtml(project?.request || "No original client message is available.")}</p>
    <h2>Requirement Analysis</h2>${requirementsHtml}
    <h2>Clarification Questions</h2>${clarificationHtml}`;
}

function sanitizeDocumentHtml(html) {
  const parsed = new DOMParser().parseFromString(String(html || ""), "text/html");
  const allowedTags = new Set(["ARTICLE", "HEADER", "FOOTER", "DIV", "SPAN", "H1", "H2", "H3", "H4", "P", "STRONG", "EM", "SMALL", "UL", "OL", "LI", "BLOCKQUOTE", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "INPUT", "BR"]);
  const allowedAttributes = new Set(["class", "data-question-list", "data-question-id", "data-question-category", "data-question-text", "data-question-rationale", "data-question-answer", "data-question-status", "data-project-field", "data-document-field", "data-document-list", "data-deliverable-id", "data-deliverable-source", "data-deliverable-title", "data-finding-id", "data-finding-title", "data-finding-status", "data-finding-detail", "data-finding-evidence", "data-live-responses", "data-live-response", "data-live-no-response", "data-live-pending", "data-live-confirmations", "data-live-question-id", "data-live-finding-id", "data-live-missing-field", "data-live-field", "data-live-source", "data-live-value", "data-response-unverified-list", "type", "checked", "aria-label"]);
  Array.from(parsed.body.querySelectorAll("*")).forEach((element) => {
    if (!allowedTags.has(element.tagName)) {
      element.replaceWith(...Array.from(element.childNodes));
      return;
    }
    Array.from(element.attributes).forEach((attribute) => {
      if (!allowedAttributes.has(attribute.name)) element.removeAttribute(attribute.name);
    });
    if (element.tagName === "INPUT" && element.getAttribute("type") !== "checkbox") element.remove();
    if (element.tagName === "INPUT" && element.checked) element.setAttribute("checked", "");
    if (element.tagName === "INPUT" && !element.checked) element.removeAttribute("checked");
  });
  return parsed.body.innerHTML;
}

function createInitialDraftData(project, requirements, deliverables) {
  const data = project?.briefData || {};
  return {
    projectName: project?.name || "",
    clientName: project?.client || "",
    overview: data.description || "",
    objectives: [...(data.objectives || [])],
    scope: [...(data.scope || [])],
    deliverables: deliverables.map((item) => ({ ...item })),
    requirements: requirements.map((item) => ({ ...item })),
    timeline: data.timeline || getConfirmedAnalysisValue(requirements, /timeline|deadline|launch|schedule|date/i),
    budget: data.budget || getConfirmedAnalysisValue(requirements, /budget|cost|price|fee|spend/i),
    resources: [...(data.resources || [])],
    constraints: [...(data.constraints || [])],
    targetAudience: data.targetAudience || "",
    platform: data.platform || "",
    technicalRequirements: [...(data.technicalRequirements || [])],
  };
}

function readInitialDraftData(html, originalData) {
  const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
  const readField = (name, fallback) => {
    const value = parsed.querySelector(`[data-document-field="${name}"]`)?.textContent?.trim();
    if (!value || value === "Not provided — to be confirmed." || value.startsWith("Needs clarification: ")) return fallback;
    return value;
  };
  const readProjectField = (name, fallback) => {
    const fields = Array.from(parsed.querySelectorAll(`[data-project-field="${name}"]`));
    const changed = fields.find((field) => field.textContent.trim() && field.textContent.trim() !== fallback);
    return changed?.textContent?.trim() || fields[0]?.textContent?.trim() || fallback;
  };
  const readList = (name, fallback) => {
    const list = parsed.querySelector(`[data-document-list="${name}"]`);
    return list ? Array.from(list.querySelectorAll(":scope > li")).map((item) => item.textContent.trim()).filter(Boolean) : fallback;
  };
  const requirementNodes = Array.from(parsed.querySelectorAll("[data-finding-id]"));
  const requirements = requirementNodes.length ? requirementNodes.map((node) => {
    const original = originalData.requirements.find((item) => String(item.id) === node.getAttribute("data-finding-id"));
    return original ? {
      ...original,
      title: node.querySelector("[data-finding-title]")?.textContent?.trim() || original.title,
      status: ANALYSIS_STATUSES.includes(node.querySelector("[data-finding-status]")?.textContent?.trim())
        ? node.querySelector("[data-finding-status]").textContent.trim()
        : original.status,
      detail: node.querySelector("[data-finding-detail]")?.textContent?.trim() || original.detail,
      evidence: node.querySelector("[data-finding-evidence]")?.textContent?.trim() === "No supporting phrase was returned by the analysis."
        ? ""
        : node.querySelector("[data-finding-evidence]")?.textContent?.trim() || "",
    } : null;
  }).filter(Boolean) : originalData.requirements;
  const deliverableList = parsed.querySelector('[data-document-list="deliverables"]');
  const editedDeliverables = deliverableList ? Array.from(deliverableList.querySelectorAll(":scope > li")).map((item, index) => {
    const id = item.getAttribute("data-deliverable-id") || `draft-deliverable-${Date.now()}-${index}`;
    return {
      id,
      title: item.querySelector("[data-deliverable-title]")?.textContent?.trim() || item.textContent.trim(),
      completed: Boolean(item.querySelector('input[type="checkbox"]')?.checked),
      source: item.getAttribute("data-deliverable-source") || "custom",
    };
  }).filter((item) => item.title) : originalData.deliverables;
  return {
    ...originalData,
    projectName: readProjectField("name", originalData.projectName),
    clientName: readProjectField("client", originalData.clientName),
    overview: readField("overview", originalData.overview),
    objectives: readList("objectives", originalData.objectives),
    scope: readList("scope", originalData.scope),
    deliverables: editedDeliverables,
    requirements,
    timeline: readField("timeline", originalData.timeline),
    budget: readField("budget", originalData.budget),
    resources: readList("resources", originalData.resources || []),
    constraints: readList("constraints", originalData.constraints || []),
    targetAudience: readField("targetAudience", originalData.targetAudience || ""),
    platform: readField("platform", originalData.platform || ""),
    technicalRequirements: readList("technicalRequirements", originalData.technicalRequirements || []),
  };
}

function syncInitialDraftProjectFields(html, data) {
  const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
  parsed.querySelectorAll('[data-project-field="name"]').forEach((field) => {
    field.textContent = data.projectName || "Project brief";
  });
  parsed.querySelectorAll('[data-project-field="client"]').forEach((field) => {
    field.textContent = data.clientName || "Client not specified";
  });
  return parsed.body.innerHTML;
}

function questionsFromDocumentHtml(html, currentQuestions, includeCustom = true) {
  const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
  const list = parsed.querySelector("[data-question-list]");
  if (!list) return currentQuestions;
  const nodes = Array.from(list.querySelectorAll("[data-question-id]"));
  const presentIds = new Set(nodes.map((node) => node.getAttribute("data-question-id")));
  const retained = currentQuestions.filter((question) => (
    includeCustom ? presentIds.has(String(question.id)) : question.source === "custom" || presentIds.has(String(question.id))
  ));
  return retained.map((question) => {
    const node = nodes.find((candidate) => candidate.getAttribute("data-question-id") === String(question.id));
    if (!node) return question;
    const text = node.querySelector("[data-question-text]")?.textContent ?? question.text;
    const category = node.querySelector("[data-question-category]")?.textContent?.trim() || question.category;
    const rationale = node.querySelector("[data-question-rationale]")?.textContent ?? question.rationale;
    const answer = node.querySelector("[data-question-answer]")?.textContent ?? question.answer;
    const status = node.querySelector("[data-question-status]")?.textContent?.trim();
    return {
      ...question,
      text,
      category,
      rationale,
      answer: answer === "No client response recorded yet." ? "" : answer,
      responseStatus: status === "Answered" ? "Answered" : status === "Pending" ? "Pending" : question.responseStatus,
      needsFurtherClarification: status === "Needs Further Clarification" ? true : question.needsFurtherClarification,
    };
  });
}

function syncDocumentQuestions(html, questions, includeCustom, project = null) {
  if (!html) return html;
  const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
  const list = parsed.querySelector("[data-question-list]");
  if (!list) return parsed.body.innerHTML;
  const visibleQuestions = includeCustom ? questions : questions.filter((question) => question.source === "analysis");
  list.innerHTML = questionDocumentList(visibleQuestions, { includeAnswers: list.querySelector("[data-question-answer]") !== null, includeCustom })
    .replace(/^<div class="document-question-list" data-question-list>|<\/div>$/g, "");
  if (includeCustom && project) {
    const data = project.initialDraft?.data || createInitialDraftData(project, project.analysis || [], project.deliverables || []);
    const requirements = data.requirements || project.analysis || [];
    const briefData = {
      ...project.briefData,
      description: data.overview,
      objectives: data.objectives,
      scope: data.scope,
      deliverables: data.deliverables,
      timeline: data.timeline,
      budget: data.budget,
    };

    parsed.querySelectorAll(".document-updated-requirements [data-live-responses]").forEach((responses) => {
      const findingNode = responses.closest("[data-finding-id]");
      const finding = requirements.find((item) => String(item.id) === findingNode?.getAttribute("data-finding-id"));
      if (finding) responses.innerHTML = updatedRequirementResponses(finding, questions);
    });

    parsed.querySelectorAll("[data-response-unverified-list]").forEach((list) => {
      list.querySelectorAll("[data-finding-id]").forEach((node) => {
        const finding = requirements.find((item) => String(item.id) === node.getAttribute("data-finding-id"));
        const responseReceived = finding && questions.some((question) =>
          question.sourceFindingId === finding.id && hasQuestionAnswer(question)
        );
        if (responseReceived) node.remove();
      });
      const requirementsContainer = list.querySelector(".document-requirements");
      if (requirementsContainer && !requirementsContainer.querySelector("[data-finding-id]")) {
        requirementsContainer.outerHTML = '<p class="document-muted">No unanswered details remain in this section.</p>';
      }
    });

    const pending = parsed.querySelector("[data-live-pending]");
    if (pending) {
      const replacement = new DOMParser().parseFromString(pendingClarificationList(questions), "text/html").body.firstElementChild;
      if (replacement) pending.replaceWith(replacement);
    }

    const confirmations = parsed.querySelector("[data-live-confirmations]");
    if (confirmations) {
      const customItems = confirmations.querySelectorAll("li:not([data-live-finding-id]):not([data-live-question-id]):not([data-live-missing-field])");
      const preservedItems = Array.from(customItems).map((item) => item.outerHTML).join("");
      const replacement = new DOMParser().parseFromString(unresolvedDocumentItems(requirements, questions, briefData), "text/html").body.firstElementChild;
      if (replacement) {
        const replacementList = replacement.querySelector("ul") || replacement;
        replacementList.insertAdjacentHTML("beforeend", preservedItems);
        confirmations.replaceWith(replacement);
      }
    }

    const liveField = (fieldName, category, pattern) => {
      const element = parsed.querySelector(`[data-live-field="${fieldName}"]`);
      if (!element || element.textContent.trim() !== element.getAttribute("data-live-value")) return;
      if (element.getAttribute("data-live-source") === "analysis") return;
      const base = briefData[fieldName]?.trim() || getConfirmedAnalysisValue(requirements, pattern);
      const response = getCategoryResponse(questions, category);
      const unclear = category === "Timeline" ? getUnclearAnalysisEvidence(requirements, pattern) : "";
      const value = base || response?.answer || (unclear ? `Unclear in original message: ${unclear}` : "Not provided — to be confirmed.");
      const source = base ? "analysis" : response ? "response" : unclear ? "unclear" : "missing";
      const text = base ? `Initial analysis: ${value}` : response ? `Client response received — unverified: ${value}` : value;
      element.textContent = text;
      element.setAttribute("data-live-source", source);
      element.setAttribute("data-live-value", text);
    };
    liveField("timeline", "Timeline", /timeline|deadline|launch|schedule|date/i);
    liveField("budget", "Budget", /budget|cost|price|fee|spend/i);
  }
  return parsed.body.innerHTML;
}

function readSavedProjects() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PROJECTS_STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function readSavedSettings() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY) || "{}");
    return {
      compactMode: saved.compactMode === true,
      reducedMotion: saved.reducedMotion === true,
      theme: ["dark", "light", "system"].includes(saved.theme) ? saved.theme : "dark",
      preferredBriefFormat: BRIEF_FORMAT_OPTIONS.includes(saved.preferredBriefFormat) ? saved.preferredBriefFormat : "Detailed",
      showRequirementStatuses: saved.showRequirementStatuses !== false,
      showSourceQuotes: saved.showSourceQuotes !== false,
    };
  } catch {
    return {
      compactMode: false,
      reducedMotion: false,
      theme: "dark",
      preferredBriefFormat: "Detailed",
      showRequirementStatuses: true,
      showSourceQuotes: true,
    };
  }
}

function App() {
  const [page, setPage] = useState(getInitialPage);
  const [projects, setProjects] = useState(readSavedProjects);
  const [settings, setSettings] = useState(readSavedSettings);
  const systemPrefersReducedMotion = useReducedMotion();
  const reducePageMotion = Boolean(systemPrefersReducedMotion || settings.reducedMotion);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [readNotificationIds, setReadNotificationIds] = useState([]);
  const [activeProject, setActiveProject] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarProjectMenuId, setSidebarProjectMenuId] = useState(null);
  const [renamingProjectId, setRenamingProjectId] = useState(null);
  const [renameDraft, setRenameDraft] = useState("");
  const requirements = Array.isArray(activeProject?.analysis) ? activeProject.analysis : [];
  const deliverables = Array.isArray(activeProject?.deliverables) ? activeProject.deliverables : [];
  const [questions, setQuestions] = useState([]);
  const questionSnapshotRef = useRef({ projectId: null, signature: "" });
  const [focusQuestionId, setFocusQuestionId] = useState(null);
  const [request, setRequest] = useState("");
  const [projectName, setProjectName] = useState("");
  const [clientName, setClientName] = useState("");
  const [toast, setToast] = useState("");
  const [reanalyzing, setReanalyzing] = useState(false);
  const [reanalyzeError, setReanalyzeError] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [filter, setFilter] = useState("All");

  useEffect(() => {
    window.history.replaceState(
      { ...window.history.state, briefReadyPage: page },
      "",
      window.location.href,
    );
    const restorePage = () => {
      const historyPage = window.history.state?.briefReadyPage;
      const hashPage = window.location.hash.slice(1);
      const nextPage = APP_PAGES.has(historyPage)
        ? historyPage
        : APP_PAGES.has(hashPage) ? hashPage : "landing";
      setPage(nextPage);
      setMobileNav(false);
      setNotificationsOpen(false);
      setSidebarProjectMenuId(null);
    };
    window.addEventListener("popstate", restorePage);
    return () => window.removeEventListener("popstate", restorePage);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects));
    } catch {
      notify("This browser could not save your briefs locally.");
    }
  }, [projects]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("compact-mode", settings.compactMode);
    root.classList.toggle("reduce-motion", settings.reducedMotion);
    const systemTheme = window.matchMedia?.("(prefers-color-scheme: light)");
    const applyTheme = () => {
      root.dataset.theme = settings.theme === "system"
        ? (systemTheme?.matches ? "light" : "dark")
        : settings.theme;
    };
    applyTheme();
    systemTheme?.addEventListener?.("change", applyTheme);
    return () => systemTheme?.removeEventListener?.("change", applyTheme);
  }, [settings.compactMode, settings.reducedMotion, settings.theme]);

  useEffect(() => {
    const closePanels = (event) => {
      if (event.type === "keydown" && event.key === "Escape") {
        setProfileMenuOpen(false);
        setNotificationsOpen(false);
        setSidebarProjectMenuId(null);
        setRenamingProjectId(null);
        setMobileNav(false);
      }
      if (event.type === "mousedown") {
        if (!event.target.closest(".profile-menu-wrap")) setProfileMenuOpen(false);
        if (!event.target.closest(".notification-wrap")) setNotificationsOpen(false);
        if (!event.target.closest(".sidebar-project-menu-wrap")) setSidebarProjectMenuId(null);
      }
    };
    document.addEventListener("mousedown", closePanels);
    document.addEventListener("keydown", closePanels);
    return () => {
      document.removeEventListener("mousedown", closePanels);
      document.removeEventListener("keydown", closePanels);
    };
  }, []);

  useEffect(() => {
    if (!activeProject) return;
    const signature = JSON.stringify(questions);
    const sameProject = questionSnapshotRef.current.projectId === activeProject.id;
    const updatedAt = sameProject && questionSnapshotRef.current.signature !== signature
      ? new Date().toISOString()
      : activeProject.updatedAt || activeProject.createdAt;
    questionSnapshotRef.current = { projectId: activeProject.id, signature };
    setActiveProject((project) => {
      if (project?.id !== activeProject.id) return project;
      return {
        ...project,
        questions,
        updatedAt,
        initialDraft: project.initialDraft?.html ? {
          ...project.initialDraft,
          html: syncDocumentQuestions(project.initialDraft.html, questions, false),
        } : project.initialDraft,
        finalDraft: project.finalDraft?.html ? {
          ...project.finalDraft,
          html: syncDocumentQuestions(project.finalDraft.html, questions, true, project),
        } : project.finalDraft,
      };
    });
    setProjects((old) => old.map((project) => project.id === activeProject.id ? {
      ...project,
      questions,
      updatedAt,
      initialDraft: project.initialDraft?.html ? {
        ...project.initialDraft,
        html: syncDocumentQuestions(project.initialDraft.html, questions, false),
      } : project.initialDraft,
      finalDraft: project.finalDraft?.html ? {
        ...project.finalDraft,
        html: syncDocumentQuestions(project.finalDraft.html, questions, true, project),
      } : project.finalDraft,
    } : project));
  }, [activeProject?.id, questions]);

  const notify = (message) => {
    setToast(message);
    window.clearTimeout(window.__briefReadyToast);
    window.__briefReadyToast = window.setTimeout(() => setToast(""), 2600);
  };

  const beginProjectRename = (project) => {
    setSidebarCollapsed(false);
    setSidebarProjectMenuId(null);
    setRenamingProjectId(project.id);
    setRenameDraft(project.name);
  };

  const cancelProjectRename = () => {
    setRenamingProjectId(null);
    setRenameDraft("");
  };

  const saveProjectRename = (projectId) => {
    const name = renameDraft.trim();
    if (!name) {
      notify("Enter a project name before saving.");
      return;
    }
    const updatedAt = new Date().toISOString();
    setProjects((old) => old.map((project) => project.id === projectId
      ? { ...project, name, updated: "Just now", updatedAt }
      : project));
    setActiveProject((project) => project?.id === projectId
      ? { ...project, name, updated: "Just now", updatedAt }
      : project);
    cancelProjectRename();
    notify("Project renamed and saved.");
  };

  const deleteProject = (project) => {
    const confirmed = window.confirm(`Delete "${project.name}"? This will permanently remove this brief from this device.`);
    if (!confirmed) return;
    setProjects((old) => old.filter((item) => item.id !== project.id));
    setSidebarProjectMenuId(null);
    if (activeProject?.id === project.id) {
      setActiveProject(null);
      setQuestions([]);
      setRequest("");
      setProjectName("");
      setClientName("");
      navigate("dashboard");
    }
    notify("Project deleted.");
  };

  const navigate = (next) => {
    if (APP_PAGES.has(next) && next !== page) {
      const url = `${window.location.pathname}${window.location.search}#${next}`;
      window.history.pushState({ ...window.history.state, briefReadyPage: next }, "", url);
      setPage(next);
    }
    setMobileNav(false);
    setNotificationsOpen(false);
    setSidebarProjectMenuId(null);
  };

  const beginNewBrief = () => {
    setActiveProject(null);
    questionSnapshotRef.current = { projectId: null, signature: "" };
    setQuestions([]);
    setFocusQuestionId(null);
    setRequest("");
    setProjectName("");
    setClientName("");
    setReanalyzeError("");
    navigate("request");
  };

  const logOut = () => {
    setNotificationsOpen(false);
    setProfileMenuOpen(false);
    setActiveProject(null);
    setQuestions([]);
    setRequest("");
    setProjectName("");
    setClientName("");
    navigate("landing");
  };

  const createProject = (event) => {
    event.preventDefault();
    const now = new Date().toISOString();
    const project = {
      id: createProjectId(), name: projectName.trim(), client: clientName.trim() || "New client",
      status: "Draft", updated: "Just now", createdAt: now, updatedAt: now,
      progress: 0, category: "New project", request, analysis: null, briefData: null,
      deliverables: [], questions: [], analysisStatus: "pending", briefStatus: "Draft",
    };
    if (!project.name) return;
    setProjects((old) => [project, ...old]);
    setActiveProject(project);
    setQuestions([]);
    setProjectName("");
    setClientName("");
    navigate("request");
  };

  const openProject = (project, targetPage = "overview", questionId = null) => {
    setActiveProject(project);
    setFocusQuestionId(questionId);
    setRequest(project.request || "");
    setProjectName(project.name || "");
    setClientName(project.client === "Client not specified" ? "" : project.client || "");
    const savedQuestions = Array.isArray(project.questions)
      ? project.questions
      : Array.isArray(project.analysis) ? questionsFromFindings(project.analysis) : [];
    const hydratedQuestions = savedQuestions.map((question) => ({
      ...question,
      sourceFindingTitle: question.sourceFindingTitle || project.analysis?.find((finding) => finding.id === question.sourceFindingId)?.title || "",
      responseStatus: question.responseStatus === "Answered" ? "Answered" : "Pending",
      needsFurtherClarification: question.needsFurtherClarification ?? question.responseStatus === "Needs Further Clarification",
    }));
    questionSnapshotRef.current = { projectId: project.id, signature: JSON.stringify(hydratedQuestions) };
    setQuestions(hydratedQuestions);
    navigate(targetPage);
  };

  const startAnalysis = (event) => {
    event.preventDefault();
    if (!request.trim()) {
      notify("Add the client’s message before reviewing requirements.");
      return;
    }
    if (!projectName.trim()) {
      notify("Add a project name before continuing.");
      return;
    }
    const now = new Date().toISOString();
    const project = activeProject
      ? { ...activeProject, name: projectName.trim(), client: clientName.trim() || "Client not specified", request, analysis: null, briefData: null, initialDraft: null, finalDraft: null, deliverables: (activeProject.deliverables || []).filter((item) => item.source !== "analysis"), analysisStatus: "pending", briefStatus: "Draft", updated: "Just now", updatedAt: now }
      : {
          id: createProjectId(),
          name: projectName.trim() || "Untitled brief",
          client: clientName.trim() || "Client not specified",
          status: "Draft",
          updated: "Just now",
          createdAt: now,
          updatedAt: now,
          progress: 0,
          category: "New brief",
          request,
          analysis: null,
          briefData: null,
          initialDraft: null,
          finalDraft: null,
          deliverables: [],
          questions: [],
          analysisStatus: "pending",
          briefStatus: "Draft",
        };
    setActiveProject(project);
    setProjects((old) => [project, ...old.filter((item) => item.id !== project.id)]);
    setQuestions((old) => activeProject ? old.filter((question) => question.source !== "analysis") : []);
    navigate("analysis");
  };

  const saveAnalysisResult = useCallback((projectId, findings, briefData) => {
    if (projectId === null || projectId === undefined) return;
    const updateProject = (project) => {
      if (project?.id !== projectId) return project;
      const currentDeliverables = Array.isArray(project.deliverables) ? project.deliverables : [];
      const previousGenerated = new Map(currentDeliverables.filter((item) => item.source === "analysis").map((item) => [item.title, item]));
      const generatedDeliverables = briefData.deliverables.map((title, index) => {
        const previous = previousGenerated.get(title);
        return { id: previous?.id || `analysis-deliverable-${index}`, title, completed: previous?.completed || false, source: "analysis" };
      });
      const customDeliverables = currentDeliverables.filter((item) => item.source !== "analysis");
      return {
        ...project,
        analysis: findings,
        briefData,
        analysisUpdatedAt: new Date().toISOString(),
        analysisAnswerSignature: "[]",
        deliverables: [...generatedDeliverables, ...customDeliverables],
        analysisStatus: "complete",
      };
    };
    setActiveProject(updateProject);
    setProjects((old) => old.map(updateProject));
    setQuestions((old) => {
      const previous = new Map(old.filter((question) => question.source === "analysis").map((question) => [question.sourceFindingId, question]));
      const customQuestions = old
        .filter((question) => question.source !== "analysis")
        .map((question) => ({ ...question, source: "custom" }));
      const generatedQuestions = questionsFromFindings(findings).map((question) => {
        const saved = previous.get(question.sourceFindingId);
        return saved ? {
          ...question, text: saved.text, category: saved.category, answer: saved.answer,
          responseStatus: saved.responseStatus, needsFurtherClarification: Boolean(saved.needsFurtherClarification), rationale: saved.rationale, sent: saved.sent,
        } : question;
      });
      return [...generatedQuestions, ...customQuestions];
    });
  }, []);

  const updateBriefProject = useCallback((projectId, changes) => {
    if (projectId === null || projectId === undefined) return;
    setActiveProject((project) => project?.id === projectId ? { ...project, ...changes } : project);
    setProjects((old) => old.map((project) => project.id === projectId ? { ...project, ...changes } : project));
  }, []);

  const reanalyzeWithAnswers = async () => {
    if (!activeProject || reanalyzing) return;
    if (!ANALYSIS_API_URL) {
      setReanalyzeError("The analysis API URL is not configured for this app.");
      return;
    }
    const projectId = activeProject.id;
    setReanalyzing(true);
    setReanalyzeError("");
    try {
      const response = await fetch(ANALYSIS_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectName: activeProject.name,
          clientName: activeProject.client || "",
          message: activeProject.request,
          existingFindings: (activeProject.analysis || []).map(({ title, detail, status, evidence }) => ({ title, explanation: detail, status, evidence })),
          clarificationAnswers: questions
            .filter((question) => getQuestionStatus(question) === "Answered" && question.answer?.trim())
            .map(({ id, text, category, answer }) => ({ id, question: text, category, answer })),
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.detail || `Analysis failed (${response.status}).`);
      const parsed = parseAnalysisResponse(payload);
      const currentAnswerSignature = answeredResponseSignature(questions);
      const update = (project) => project?.id === projectId ? {
        ...project,
        analysis: parsed.findings,
        briefData: parsed.briefData,
        analysisStatus: "complete",
        analysisUpdatedAt: new Date().toISOString(),
        analysisAnswerSignature: currentAnswerSignature,
        finalDraft: null,
        updatedAt: new Date().toISOString(),
      } : project;
      setActiveProject(update);
      setProjects((old) => old.map(update));
      setQuestions((old) => {
        const previousByFinding = new Map(old.filter((question) => question.source === "analysis").map((question) => [question.sourceFindingId, question]));
        const generated = questionsFromFindings(parsed.findings).map((question) => {
          const previous = previousByFinding.get(question.sourceFindingId);
          return previous ? { ...question, text: previous.text, category: previous.category, answer: previous.answer, responseStatus: previous.responseStatus, needsFurtherClarification: Boolean(previous.needsFurtherClarification), sent: previous.sent } : question;
        });
        const generatedIds = new Set(generated.map((question) => String(question.id)));
        const resolvedQuestions = old.filter((question) => question.source === "analysis" && !generatedIds.has(String(question.id)));
        return [...generated, ...resolvedQuestions, ...old.filter((question) => question.source === "custom")];
      });
      notify("Analysis updated using the original message and recorded client answers.");
    } catch (error) {
      setReanalyzeError(error.message || "The updated analysis could not be completed.");
    } finally {
      setReanalyzing(false);
    }
  };

  const generateInitialDraft = () => {
    if (!activeProject || !Array.isArray(activeProject.analysis)) {
      notify("Complete the requirement analysis before generating the initial draft.");
      return;
    }
    const savedDraft = {
      ...(activeProject.initialDraft || {
        data: createInitialDraftData(activeProject, requirements, deliverables),
        createdAt: new Date().toISOString(),
      }),
      html: normalizeInitialDraftStructure(activeProject.initialDraft?.html || createInitialDraftHtml(activeProject, requirements, questions, deliverables, settings)),
    };
    updateBriefProject(activeProject.id, { initialDraft: savedDraft });
    navigate("initialDraft");
  };

  const openFinalBrief = () => {
    if (!activeProject) return;
    if (hasUnanalysedAnswers(activeProject, questions)) {
      notify("Reanalyse the requirements with the latest client answers before generating the Final Brief.");
      return;
    }
    if (!activeProject.initialDraft?.html) {
      notify("Generate and save the initial draft before creating the final project brief.");
      navigate("analysis");
      return;
    }
    const initialData = activeProject.initialDraft?.data || createInitialDraftData(activeProject, requirements, deliverables);
    const finalProject = {
      ...activeProject,
      name: initialData.projectName || activeProject.name,
      client: initialData.clientName || activeProject.client,
      briefData: {
        ...activeProject.briefData,
        description: initialData.overview,
        objectives: initialData.objectives,
        scope: initialData.scope,
        deliverables: initialData.deliverables,
        timeline: initialData.timeline,
        budget: initialData.budget,
      },
    };
    const currentClarifications = clarificationSelectionSignature(questions);
    const currentRequirements = JSON.stringify(requirements.map(({ id, title, detail, status, evidence }) => ({ id, title, detail, status, evidence })));
    const firstDraftChanged = activeProject.initialDraft?.updatedAt &&
      activeProject.finalDraft?.sourceDraftUpdatedAt !== activeProject.initialDraft.updatedAt;
    const clarificationSelectionChanged = activeProject.finalDraft?.sourceClarificationSignature !== currentClarifications;
    const requirementAnalysisChanged = activeProject.finalDraft?.sourceRequirementsSignature !== currentRequirements;
    const savedFinal = activeProject.finalDraft?.html && !firstDraftChanged && !clarificationSelectionChanged && !requirementAnalysisChanged
      ? { ...activeProject.finalDraft, html: syncDocumentQuestions(activeProject.finalDraft.html, questions, true, activeProject) }
      : {
          html: createFinalDraftHtml(finalProject, requirements, questions, initialData.deliverables, settings),
          createdAt: new Date().toISOString(),
          sourceDraftUpdatedAt: activeProject.initialDraft?.updatedAt || activeProject.initialDraft?.createdAt,
          sourceClarificationSignature: currentClarifications,
          sourceRequirementsSignature: currentRequirements,
        };
    updateBriefProject(activeProject.id, { finalDraft: savedFinal });
    navigate("brief");
  };

  const saveEditableDocument = (key, html) => {
    if (!activeProject) return;
    const safeHtml = sanitizeDocumentHtml(html);
    const updatedQuestions = questionsFromDocumentHtml(safeHtml, questions, key === "finalDraft");
    if (key === "initialDraft") {
      const currentData = activeProject.initialDraft?.data || createInitialDraftData(activeProject, requirements, deliverables);
      const data = readInitialDraftData(safeHtml, currentData);
      const normalizedData = {
        ...data,
        deliverables: data.deliverables.map((item, index) => ({
          ...item,
          id: item.id || `draft-deliverable-${index}`,
        })),
      };
      const savedHtml = normalizeInitialDraftStructure(syncInitialDraftProjectFields(safeHtml, normalizedData));
      const projectChanges = {
        name: normalizedData.projectName,
        client: normalizedData.clientName,
        deliverables: normalizedData.deliverables,
        initialDraft: { ...activeProject.initialDraft, html: savedHtml, data: normalizedData, updatedAt: new Date().toISOString() },
      };
      updateBriefProject(activeProject.id, projectChanges);
    } else {
      updateBriefProject(activeProject.id, {
        finalDraft: { ...activeProject.finalDraft, html: safeHtml, updatedAt: new Date().toISOString() },
      });
    }
    if (updatedQuestions !== questions) {
      setQuestions(updatedQuestions);
    }
  };

  const saveAnalysisStatus = useCallback((projectId, status) => {
    if (projectId === null || projectId === undefined) return;
    setActiveProject((project) => project?.id === projectId ? { ...project, analysisStatus: status } : project);
    setProjects((old) => old.map((project) => project.id === projectId ? { ...project, analysisStatus: status } : project));
  }, []);

  const saveBrief = (projectId) => {
    setProjects((old) => old.map((project) => project.id === projectId
      ? { ...project, updatedAt: new Date().toISOString() }
      : project));
    setActiveProject((project) => project?.id === projectId
      ? { ...project, updatedAt: new Date().toISOString() }
      : project);
    notify("Brief changes saved on this device.");
  };

  const saveRequirementReview = useCallback((projectId, findingId, changes) => {
    if (projectId === null || projectId === undefined) return;
    const update = (project) => project?.id === projectId
      ? { ...project, analysis: (project.analysis || []).map((finding) => finding.id === findingId ? { ...finding, ...changes } : finding), updatedAt: new Date().toISOString() }
      : project;
    setActiveProject(update);
    setProjects((old) => old.map(update));
  }, []);

  const addQuestion = () => {
    setQuestions((old) => [...old, {
      id: `custom-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      source: "custom",
      text: "",
      category: "Functionality",
      rationale: "",
      answer: "",
      responseStatus: "Pending",
      needsFurtherClarification: false,
      sent: false,
    }]);
  };

  const navItems = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "request", label: "Create New Brief", icon: Plus },
    { id: "projects", label: "My Briefs", icon: FolderKanban },
  ];

  const recentProjects = useMemo(() => projects
    .slice()
    .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0))
    .slice(0, 5), [projects]);
  const notificationItems = useMemo(() => projects
    .map((project) => ({ project, pending: (project.questions || []).filter((question) => getQuestionStatus(question) !== "Answered") }))
    .filter(({ pending }) => pending.length > 0)
    .sort((a, b) => new Date(b.project.updatedAt || b.project.createdAt || 0) - new Date(a.project.updatedAt || a.project.createdAt || 0))
    .slice(0, 5)
    .map(({ project, pending }) => ({
      id: `project-${project.id}`,
      title: `${pending.length} pending clarification${pending.length === 1 ? "" : "s"}`,
      detail: project.name,
      date: formatProjectDate(project),
      projectId: project.id,
      questionId: pending[0]?.id,
    })), [projects]);
  const unreadNotifications = notificationItems.filter((item) => !readNotificationIds.includes(item.id)).length;
  const profileInitial = "W";
  const profileName = "Workspace";

  const pageTitle = {
    dashboard: "Dashboard", projects: "My Briefs", create: "Create a project",
    request: "Create a New Brief", overview: "Project overview", analysis: "Review Requirements",
    initialDraft: "Initial Project Draft", questions: "Clarification questions", client: "Client interview", brief: "Final project brief",
    settings: "Settings", help: "Help Center"
  }[page] || "Overview";

  if (["landing", "login", "signup"].includes(page)) {
    return <EntryExperience page={page} navigate={navigate} onAuthenticate={() => navigate("dashboard")} />;
  }

  return (
    <div className={`app-shell ${page === "dashboard" ? "dashboard-shell" : ""} ${sidebarCollapsed ? "sidebar-is-collapsed" : ""}`}>
      <AuroraBackground />
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <aside id="app-sidebar" className={`sidebar ${sidebarCollapsed ? "sidebar-collapsed" : ""} ${mobileNav ? "sidebar-open" : ""}`} aria-label="Primary navigation">
        <div className="brand">
          <div className="brand-mark" title="BriefReady"><CommandMark /></div>
          <span>brief<span className="brand-light">ready</span></span>
          <button className="icon-button sidebar-collapse-toggle" type="button" onClick={() => setSidebarCollapsed((collapsed) => !collapsed)} aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"} title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {sidebarCollapsed ? <PanelLeftOpen size={17}/> : <PanelLeftClose size={17}/>}
          </button>
          <button className="icon-button mobile-close" onClick={() => setMobileNav(false)} aria-label="Close menu"><X size={18}/></button>
        </div>
        <div className="sidebar-primary-navigation">
          <div className="nav-label">WORKSPACE</div>
          <nav className="side-nav" aria-label="Workspace navigation">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${page === id || (id === "projects" && ["create","overview","analysis","initialDraft","questions","client","brief"].includes(page)) ? "active" : ""}`} onClick={() => navigate(id === "request" ? "request" : id)} aria-label={label} title={label} aria-current={page === id ? "page" : undefined}>
              <Icon size={17} aria-hidden="true"/><span>{label}</span>
            </button>
          ))}
          </nav>
        </div>
        <section className="sidebar-recent" aria-label="Recent briefs">
          <div className="sidebar-recent-heading">
            <span className="nav-label">RECENT BRIEFS</span>
            <button className="sidebar-view-all" type="button" onClick={() => navigate("projects")} aria-label="View all briefs" title="View all briefs"><span>View all</span><ArrowUpRight size={13}/></button>
          </div>
          {recentProjects.length > 0 ? <div className="sidebar-recent-list">
            {recentProjects.map((project) => <div className="sidebar-project-item" key={project.id}>
              {renamingProjectId === project.id ? <form className="sidebar-project-rename" onSubmit={(event) => { event.preventDefault(); saveProjectRename(project.id); }} onKeyDown={(event) => { if (event.key === "Escape") cancelProjectRename(); }}>
                <input autoFocus aria-label={`Rename ${project.name}`} value={renameDraft} onChange={(event) => setRenameDraft(event.target.value)} />
                <button type="submit" aria-label="Save project name" title="Save"><Check size={15}/></button>
                <button type="button" onClick={cancelProjectRename} aria-label="Cancel rename" title="Cancel"><X size={15}/></button>
              </form> : <>
                <button className="sidebar-recent-item" type="button" onClick={() => openProject(project)} aria-label={`Open ${project.name}`} title={project.name}>
                  <FileText size={15} aria-hidden="true"/>
                  <span><strong>{project.name}</strong><small>{formatProjectDate(project)}</small></span>
                </button>
                <div className="sidebar-project-menu-wrap">
                  <button className="sidebar-project-menu-toggle" type="button" onClick={() => { if (sidebarCollapsed) setSidebarCollapsed(false); setSidebarProjectMenuId((openId) => openId === project.id ? null : project.id); }} aria-label={`More options for ${project.name}`} title={`More options for ${project.name}`} aria-expanded={sidebarProjectMenuId === project.id} aria-haspopup="menu">
                    <MoreHorizontal size={17}/>
                  </button>
                  {sidebarProjectMenuId === project.id && <div className="sidebar-project-menu" id={`sidebar-project-menu-${project.id}`} role="menu">
                    <button type="button" role="menuitem" onClick={() => beginProjectRename(project)}>Rename</button>
                    <button type="button" role="menuitem" className="is-danger" onClick={() => deleteProject(project)}>Delete</button>
                  </div>}
                </div>
              </>}
            </div>)}
          </div> : <div className="sidebar-recent-empty" title="No saved briefs yet."><FileText size={15} aria-hidden="true"/><span>No saved briefs yet.</span></div>}
        </section>
        <div className="sidebar-bottom">
          <nav className="side-nav sidebar-utility-nav" aria-label="Tools">
            <button className={`nav-item ${page === "settings" ? "active" : ""}`} onClick={() => navigate("settings")}><Settings size={17}/><span>Settings</span></button>
            <button className={`nav-item ${page === "help" ? "active" : ""}`} onClick={() => navigate("help")}><CircleHelp size={17}/><span>Help Center</span></button>
          </nav>
          <div className="profile-menu-wrap">
            <button className="profile-row" type="button" onClick={() => setProfileMenuOpen((open) => !open)} aria-label="Workspace menu" title="Workspace menu" aria-expanded={profileMenuOpen} aria-haspopup="menu">
              <div className="profile-avatar">{profileInitial}</div>
              <div className="profile-copy"><strong>{profileName}</strong><span>BriefReady workspace</span></div>
              <MoreHorizontal size={18} className="muted-icon"/>
            </button>
            {profileMenuOpen && <div className="profile-menu" role="menu">
              <button role="menuitem" onClick={() => navigate("settings")}><Settings size={16}/><span>Workspace preferences</span></button>
              <button role="menuitem" onClick={() => navigate("help")}><CircleHelp size={16}/><span>Help Center</span></button>
              <div className="workspace-menu-divider"/>
              <button role="menuitem" className="workspace-logout" onClick={logOut}><LogOut size={16}/><span>Log out</span></button>
            </div>}
          </div>
        </div>
      </aside>

      {mobileNav && <button className="mobile-scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation"/>}

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open menu" aria-expanded={mobileNav} aria-controls="app-sidebar"><Menu size={19}/></button>
            <span className="breadcrumb">Workspace</span><span className="crumb-slash">/</span><span className="breadcrumb-current">{pageTitle}</span>
          </div>
          <div className="topbar-actions">
            <div className="notification-wrap">
              <button className="icon-button notification-button" onClick={() => setNotificationsOpen((open) => !open)} aria-label="Notifications" aria-expanded={notificationsOpen}>
                <Bell size={18}/>{unreadNotifications > 0 && <i/>}
              </button>
              {notificationsOpen && <div className="notification-panel" role="dialog" aria-label="Notifications">
                <div className="notification-panel-head"><strong>Notifications</strong>{notificationItems.length > 0 && <button type="button" onClick={() => setReadNotificationIds(notificationItems.map((item) => item.id))}>Mark all read</button>}</div>
                {notificationItems.length > 0 ? <div className="notification-list">
                  {notificationItems.map((item) => <button type="button" key={item.id} onClick={() => { setReadNotificationIds((ids) => [...new Set([...ids, item.id])]); const project = projects.find((project) => `project-${project.id}` === item.id); if (project) openProject(project, "questions", item.questionId); }}>
                    <span className={readNotificationIds.includes(item.id) ? "notification-read-dot" : "notification-unread-dot"}/>
                    <span><strong>{item.title}</strong><small>{item.detail}</small><time>{item.date}</time></span>
                    <ArrowUpRight size={14}/>
                  </button>)}
                </div> : <div className="notification-empty"><CheckCheck size={18}/><strong>You're all caught up</strong><p>Brief updates will appear here as you work.</p></div>}
              </div>}
            </div>
          </div>
        </header>

        <div className="content-wrap">
          <div className="page-transition-stage">
            <AnimatePresence initial={false} mode="sync">
              <motion.div
                key={page}
                className={`page-transition page-transition-${page}`}
                initial={reducePageMotion ? false : { clipPath: "circle(0% at 50% 50%)", opacity: 0.35, scale: 0.985 }}
                animate={{
                  clipPath: reducePageMotion ? "none" : "circle(150% at 50% 50%)",
                  opacity: 1,
                  scale: 1,
                }}
                exit={reducePageMotion ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.995 }}
                transition={reducePageMotion
                  ? { duration: 0 }
                  : {
                    clipPath: { duration: 0.42, ease: [0.22, 1, 0.36, 1] },
                    opacity: { duration: 0.34, ease: [0.22, 1, 0.36, 1] },
                    scale: { duration: 0.42, ease: [0.22, 1, 0.36, 1] },
                  }}
                style={{ gridArea: "1 / 1", minWidth: 0, willChange: reducePageMotion ? "auto" : "clip-path, opacity, transform" }}
              >
          {page === "dashboard" && <Dashboard onCreate={beginNewBrief}/>}
          {page === "projects" && <Projects projects={projects} onCreate={beginNewBrief} onOpen={openProject}/>}
          {page === "create" && <CreateProject onSubmit={createProject} name={projectName} setName={setProjectName} client={clientName} setClient={setClientName} onCancel={() => navigate("dashboard")}/>}
          {page === "request" && <RequestPage request={request} setRequest={setRequest} name={projectName} setName={setProjectName} client={clientName} setClient={setClientName} onAnalyze={startAnalysis} onBack={() => navigate("dashboard")}/>}
          {page === "overview" && <ProjectOverview project={activeProject} requirements={requirements} questionCount={questions.length} onAnalyze={() => navigate("analysis")} onQuestions={() => navigate(activeProject?.initialDraft?.html ? "questions" : "analysis")} onBrief={openFinalBrief}/>}
          {page === "analysis" && <AnalysisResults project={activeProject} onBack={() => navigate("request")} onInitialDraft={generateInitialDraft} onAnalysisResult={saveAnalysisResult} onAnalysisStatus={saveAnalysisStatus} onRequirementUpdate={saveRequirementReview}/>}
          {page === "initialDraft" && <InitialDraft project={activeProject} onSave={(html) => saveEditableDocument("initialDraft", html)} onBack={() => navigate("analysis")} onQuestions={() => navigate("questions")}/>}
          {page === "questions" && <Questions project={activeProject} questions={questions} setQuestions={setQuestions} addQuestion={addQuestion} focusQuestionId={focusQuestionId} onReanalyze={reanalyzeWithAnswers} reanalyzing={reanalyzing} reanalyzeError={reanalyzeError} onBack={() => navigate(activeProject?.initialDraft ? "initialDraft" : "analysis")} onBrief={openFinalBrief}/>}
          {page === "client" && <ClientPortal questions={questions} setQuestions={setQuestions} notify={notify}/>}
          {page === "brief" && <FinalBrief project={activeProject} requirements={activeProject?.initialDraft?.data?.requirements || requirements} questions={questions} deliverables={activeProject?.initialDraft?.data?.deliverables || deliverables} onDocumentSave={(html) => saveEditableDocument("finalDraft", html)} onBack={() => navigate("questions")} onSave={() => saveBrief(activeProject?.id)}/>}
          {page === "settings" && <SettingsPage settings={settings} setSettings={setSettings} notify={notify}/>}
          {page === "help" && <HelpCenter onNavigate={navigate}/>}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </main>
      {toast && <div className="toast"><Check size={16}/>{toast}</div>}
    </div>
  );
}

function CommandMark() {
  return <svg viewBox="0 0 24 24" width="19" height="19" fill="none" aria-hidden="true"><path d="M8 4.5a3.5 3.5 0 1 0 0 7h8a3.5 3.5 0 1 0-3.5-3.5v8a3.5 3.5 0 1 0 3.5-3.5H8a3.5 3.5 0 1 0 3.5 3.5v-8A3.5 3.5 0 1 0 8 11.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>;
}

function Eyebrow({ children, dot = false }) {
  return <div className="eyebrow">{dot && <span className="pulse-dot"/>}{children}</div>;
}

function PageHeading({ eyebrow, title, description, action }) {
  return <div className={`page-heading${eyebrow ? "" : " page-heading-no-eyebrow"}`}>
    <div>{eyebrow && <Eyebrow dot>{eyebrow}</Eyebrow>}<h1>{title}</h1><p>{description}</p></div>
    {action}
  </div>;
}

function Button({ children, variant = "primary", onClick, icon: Icon, type = "button", disabled = false, ariaLabel, title }) {
  return <button type={type} className={`button button-${variant}`} onClick={onClick} disabled={disabled} aria-label={ariaLabel} title={title}>{Icon && <Icon size={16} />}{children && <span>{children}</span>}</button>;
}

function formatProjectDate(project) {
  const value = project.updatedAt || project.createdAt;
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  const elapsed = Math.max(0, Date.now() - date.getTime());
  if (elapsed < 60_000) return "Just now";
  if (elapsed < 60 * 60_000) return `${Math.floor(elapsed / 60_000)} minutes ago`;
  if (elapsed < 24 * 60 * 60_000) return `${Math.floor(elapsed / (60 * 60_000))} hours ago`;
  if (elapsed < 48 * 60 * 60_000) return "Yesterday";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function getProjectStatusLabel(project) {
  if (project.briefStatus === "Ready for Review") return "Ready for Review";
  return project.status === "Completed" ? "Completed" : "Draft";
}

function SettingsPage({ settings, setSettings, notify }) {
  const [draft, setDraft] = useState(settings);

  useEffect(() => setDraft(settings), [settings]);

  const update = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const save = (event) => {
    event.preventDefault();
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(draft));
      setSettings(draft);
      notify("Preferences saved on this device.");
    } catch {
      notify("Your browser could not save these preferences.");
    }
  };

  return <>
    <PageHeading eyebrow="PREFERENCES" title={<>Settings <em>and preferences.</em></>} description="Adjust the appearance of your workspace and the format of new briefs."/>
    <form className="settings-layout" onSubmit={save}>
      <section className="surface-card settings-section">
        <Eyebrow>APPEARANCE</Eyebrow>
        <h2>Appearance</h2>
        <label className="settings-toggle"><span><strong>Compact spacing</strong><small>Reduce padding in workspace panels.</small></span><input type="checkbox" checked={draft.compactMode} onChange={(event) => update("compactMode", event.target.checked)}/></label>
        <label className="settings-toggle"><span><strong>Reduce motion</strong><small>Minimise interface animations and transitions.</small></span><input type="checkbox" checked={draft.reducedMotion} onChange={(event) => update("reducedMotion", event.target.checked)}/></label>
        <fieldset className="theme-settings">
          <legend>Theme</legend>
          <div className="theme-choice-list">
            {[["dark", "Dark", "Charcoal surfaces and emerald accents"], ["light", "Light", "Bright surfaces with the same emerald accent"], ["system", "System", "Follow your device appearance preference"]].map(([value, label, description]) => (
              <label className={`theme-choice${draft.theme === value ? " is-selected" : ""}`} key={value}>
                <input type="radio" name="theme" value={value} checked={draft.theme === value} onChange={() => update("theme", value)}/>
                <span><strong>{label}</strong><small>{description}</small></span>
              </label>
            ))}
          </div>
        </fieldset>
      </section>
      <section className="surface-card settings-section">
        <Eyebrow>BRIEF PREFERENCES</Eyebrow>
        <h2>Generated briefs</h2>
        <div className="settings-grid settings-preference-grid">
          <label>Preferred brief format<select value={draft.preferredBriefFormat} onChange={(event) => update("preferredBriefFormat", event.target.value)}>{BRIEF_FORMAT_OPTIONS.map((format) => <option key={format} value={format}>{format}</option>)}</select><small className="settings-field-help">Applied to newly generated final briefs.</small></label>
        </div>
        <div className="settings-brief-toggles">
          <label className="settings-toggle"><span><strong>Show requirement statuses</strong><small>Include Confirmed, Unclear and Missing labels in new briefs.</small></span><input type="checkbox" checked={draft.showRequirementStatuses} onChange={(event) => update("showRequirementStatuses", event.target.checked)}/></label>
          <label className="settings-toggle"><span><strong>Show source quotes</strong><small>Include the original client message and exact supporting quotes.</small></span><input type="checkbox" checked={draft.showSourceQuotes} onChange={(event) => update("showSourceQuotes", event.target.checked)}/></label>
        </div>
      </section>
      <div className="settings-actions"><Button type="submit" icon={Check}>Save preferences</Button></div>
    </form>
  </>;
}

function HelpCenter({ onNavigate }) {
  const faqs = [
    ["How do I create my first brief?", "Open Create New Brief, name the project and paste the original client message. BriefReady keeps that message attached to the brief."],
    ["What does the analysis show?", "Analysis separates stated requirements from unclear or missing details. It uses only the project message and configured analysis service."],
    ["How do clarification questions work?", "Review generated questions, edit or add your own, then record the client's answers. Answered questions help determine whether a brief is ready."],
    ["Where are projects stored?", "Projects and supported preferences are saved locally in this browser. Clearing browser data removes them."],
  ];
  return <>
    <PageHeading eyebrow="SUPPORT" title={<>Help <em>Center.</em></>} description="Learn how to move from a client conversation to a clear, reviewable project brief."/>
    <section className="help-grid">
      <article className="surface-card help-card"><div className="help-icon"><MessageCircle size={18}/></div><Eyebrow>GET STARTED</Eyebrow><h2>Start with the conversation</h2><p>Use the original client message rather than a summary so important wording and missing details stay visible.</p><button type="button" onClick={() => onNavigate("request")}>Open the brief editor <ArrowRight size={14}/></button></article>
      <article className="surface-card help-card"><div className="help-icon"><Sparkles size={18}/></div><Eyebrow>REVIEW</Eyebrow><h2>Check every requirement</h2><p>Confirm stated details, resolve unclear items and keep missing information explicit until the client responds.</p><button type="button" onClick={() => onNavigate("projects")}>View your briefs <ArrowRight size={14}/></button></article>
      <article className="surface-card help-card"><div className="help-icon"><Settings size={18}/></div><Eyebrow>WORKSPACE</Eyebrow><h2>Set your preferences</h2><p>Choose your workspace theme and spacing, and set how requirement statuses and source quotes appear in new briefs. Preferences are saved in this browser.</p><button type="button" onClick={() => onNavigate("settings")}>Open preferences <ArrowRight size={14}/></button></article>
    </section>
    <section className="help-faqs">
      <div className="section-head"><div><Eyebrow>COMMON QUESTIONS</Eyebrow><h2>Frequently asked questions</h2></div></div>
      {faqs.map(([question, answer]) => <details className="surface-card help-faq" key={question}><summary><span>{question}</span><ChevronDown size={16}/></summary><p>{answer}</p></details>)}
    </section>
  </>;
}

function Dashboard({ onCreate }) {
  return <section className="dashboard-welcome">
    <div className="welcome-copy">
      <h1>Welcome to <em>BriefReady.</em></h1>
      <Button onClick={onCreate} icon={Plus}>Create New Brief</Button>
    </div>
  </section>;
}

function StatCard({ label, value, note, icon: Icon, trend }) {
  return <div className="stat-card shimmer"><div className="stat-top"><span>{label}</span><Icon size={16}/></div><div className="stat-value">{value}</div><div className="stat-bottom"><span>{note}</span><small>{trend}</small></div></div>;
}

function ProjectTable({ projects, onOpen }) {
  return <div className="brief-card-grid">
    {projects.map((p) => {
      const status = getProjectStatusLabel(p);
      const description = p.briefData?.description?.trim() || p.request?.trim() || "No project description has been added yet.";
      return <article className="brief-project-card surface-card" key={p.id}>
        <div className="brief-card-head"><span className="project-symbol"><FileText size={17}/></span><StatusPill status={status}/></div>
        <h2>{p.name}</h2>
        <span className="brief-card-client">CLIENT · {p.client && p.client !== "Client not specified" ? p.client : "Not specified"}</span>
        <p className="brief-card-description">{description}</p>
        <div className="brief-card-footer"><span>Updated <strong>{formatProjectDate(p)}</strong></span><button type="button" onClick={() => onOpen(p)}>View Brief <ArrowUpRight size={14}/></button></div>
      </article>;
    })}
  </div>;
}

function StatusPill({ status }) {
  const cls = status.toLowerCase().replaceAll(" ","-");
  return <span className={`status-pill status-${cls}`}><i/>{status}</span>;
}

function Projects({ projects, onCreate, onOpen }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => projects.filter(p => `${p.name} ${p.client}`.toLowerCase().includes(query.toLowerCase())), [projects, query]);
  return <>
    <PageHeading eyebrow="PROJECT LIBRARY" title={<>Your work, <em>organised.</em></>} description="Every conversation, decision and deliverable — in one workspace." action={<Button onClick={onCreate} icon={Plus}>Create New Brief</Button>}/>
    <div className="toolbar"><div className="search-box"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search projects..."/></div><span className="result-count">{filtered.length} PROJECTS</span></div>
    {filtered.length > 0 ? <ProjectTable projects={filtered} onOpen={onOpen}/> : <div className="brief-empty-state library-empty">
      <div className="empty-file-icon"><FileText size={20}/></div>
      <div className="empty-state-copy">
        <h2>{query ? "No briefs match that search." : "No briefs yet."}</h2>
        <p>{query ? "Try another project name." : "Your saved project briefs will appear here."}</p>
      </div>
      {!query && <Button onClick={onCreate} icon={Plus}>Create Your First Brief</Button>}
    </div>}
  </>;
}

function CreateProject({ onSubmit, name, setName, client, setClient, onCancel }) {
  return <div className="form-page narrow">
    <button className="back-link" onClick={onCancel}><ArrowLeft size={15}/> Back to overview</button>
    <PageHeading eyebrow="NEW WORKSPACE" title={<>Start with <em>the basics.</em></>} description="Add a few details to create a home for this client conversation."/>
    <form className="surface-card form-card" onSubmit={onSubmit}>
      <div className="form-section-title"><span className="number-chip">01</span><div><strong>Project details</strong><small>Give this project a clear identity.</small></div></div>
      <label>Project name <span className="required">*</span><input required value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. E-commerce website redesign"/></label>
      <label>Client or organisation<input value={client} onChange={e=>setClient(e.target.value)} placeholder="e.g. Maya Studios"/></label>
      <label>Project type<select defaultValue=""><option value="" disabled>Select a category</option><option>Website</option><option>Mobile application</option><option>Branding</option><option>UI/UX design</option><option>Other</option></select></label>
      <div className="form-actions"><Button variant="ghost" onClick={onCancel}>Cancel</Button><Button type="submit" icon={ArrowRight}>Continue to request</Button></div>
    </form>
  </div>;
}

function RequestPage({ request, setRequest, name, setName, client, setClient, onAnalyze, onBack }) {
  const characters = request.length;

  return <div className="form-page brief-form-page">
    <button className="back-link" onClick={onBack}><ArrowLeft size={15}/> Back to workspace</button>
    <PageHeading title="Create a New Brief" description="Turn your client's message into a clear, structured project brief."/>
    <form className="new-brief-form" onSubmit={onAnalyze}>
      <section className="surface-card brief-details-card">
        <div className="form-section-title"><span className="number-chip">01</span><div><strong>Project details</strong><small>Give this client request a name.</small></div></div>
        <div className="request-meta-grid">
          <label><span>Project Name <span className="required">*</span></span><input required value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. E-commerce Website for a Clothing Brand"/></label>
          <label>Client Name <span className="optional-label">OPTIONAL</span><input value={client} onChange={e=>setClient(e.target.value)} placeholder="e.g. Maya Studios"/></label>
        </div>
      </section>
      <section className="surface-card request-editor brief-request-card">
        <div className="brief-request-heading">
          <div className="form-section-title"><span className="number-chip">02</span><div><strong>Client Request Input</strong><small>Paste the original message, email or call notes.</small></div></div>
        </div>
        <label className="request-label" htmlFor="client-request">Client message <span className="required">*</span></label>
        <textarea id="client-request" required value={request} onChange={e=>setRequest(e.target.value)} placeholder="Paste your client's message here... Include all the details they shared, even if they're unclear or incomplete." rows={12} aria-describedby="request-help request-count"/>
        <div className="editor-footer" id="request-count"><span>{characters.toLocaleString()} characters</span><span>{request.trim().split(/\s+/).filter(Boolean).length} words</span></div>
        <p className="request-help" id="request-help">Don't worry about organising the message. BriefReady will identify the important details for you.</p>
        <div className="brief-submit-row">
          <span className="submit-hint"><ShieldCheck size={14}/> Your original message stays attached to this brief.</span>
          <Button type="submit" icon={Sparkles} disabled={!request.trim()}>Analyse Request</Button>
        </div>
      </section>
    </form>
  </div>;
}

function AnalysisResults({ project, onBack, onInitialDraft, onAnalysisResult, onAnalysisStatus, onRequirementUpdate }) {
  const [attempt, setAttempt] = useState(0);
  const [analysis, setAnalysis] = useState(() => Array.isArray(project?.analysis)
    ? { status: "complete", findings: project.analysis }
    : { status: "pending", findings: [] });

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const updateStatus = (next) => {
      setAnalysis(next);
      onAnalysisStatus(project?.id, next.status);
    };

    if (!project?.request?.trim()) {
      updateStatus({ status: "empty", findings: [] });
    } else if (Array.isArray(project.analysis)) {
      setAnalysis({ status: "complete", findings: project.analysis });
    } else if (!ANALYSIS_API_URL) {
      updateStatus({ status: "pending", findings: [] });
    } else {
      updateStatus({ status: "loading", findings: [] });
      fetch(ANALYSIS_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectName: project.name,
          clientName: project.client,
          message: project.request,
        }),
        signal: controller.signal,
      })
        .then(async (response) => {
          let payload;
          try {
            payload = await response.json();
          } catch {
            if (!response.ok) throw new Error(`Analysis request failed with status ${response.status}.`);
            throw new Error("The analysis service returned invalid JSON.");
          }
          if (!response.ok) {
            const detail = payload && typeof payload.detail === "string"
              ? payload.detail
              : `Analysis request failed with status ${response.status}.`;
            throw new Error(detail);
          }
          return payload;
        })
        .then(parseAnalysisResponse)
        .then(({ findings, briefData }) => {
          if (cancelled) return;
          setAnalysis({ status: "complete", findings });
          onAnalysisResult(project.id, findings, briefData);
        })
        .catch((error) => {
          if (cancelled || error.name === "AbortError") return;
          updateStatus({ status: "error", findings: [], message: error.message || "The analysis request failed." });
        });
    }

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [attempt, onAnalysisResult, onAnalysisStatus, project?.analysis, project?.client, project?.id, project?.name, project?.request]);

  const counts = ANALYSIS_STATUSES.map((status) => ({
    status,
    count: analysis.findings.filter((finding) => finding.status === status).length,
  }));
  const statusLabels = {
    complete: "Analysis Complete",
    loading: "Analysing Request",
    pending: "Analysis Pending",
    error: "Analysis Error",
    empty: "Request Unavailable",
  };

  return <>
    <PageHeading
      eyebrow="REVIEW REQUIREMENTS"
      title="Review Requirements"
      description="Here's what we understood from your client's request."
      action={<span className={`analysis-status status-${analysis.status}`}><i/>{statusLabels[analysis.status]}</span>}
    />
    <div className="analysis-project-name"><span>PROJECT</span><strong>{project?.name || "Untitled brief"}</strong></div>
    <div className={`review-summary analysis-summary${analysis.status === "complete" ? " is-complete" : ""}`}>
      {counts.map(({ status, count }) => <div className={`review-count count-${status.toLowerCase()}`} key={status}>
        <span>{status}</span><strong>{analysis.status === "complete" ? String(count).padStart(2, "0") : "—"}</strong>
      </div>)}
    </div>
    <section className="analysis-breakdown">
      <div className="section-head"><div><Eyebrow>ANALYSIS</Eyebrow><h2>Requirement Breakdown</h2></div></div>
      {analysis.status === "complete" && analysis.findings.length > 0 && <div className="review-list">
        {analysis.findings.map((finding, index) => <article className="requirement-card surface-card" key={finding.id}>
          <div className="requirement-index">{String(index + 1).padStart(2, "0")}</div>
          <div className="requirement-content">
            <div className="requirement-title-row"><h3>{finding.title}</h3><select className="finding-status-select" aria-label={`Status for ${finding.title}`} value={finding.status} onChange={(event) => onRequirementUpdate(project.id, finding.id, { status: event.target.value })}>{ANALYSIS_STATUSES.map((status) => <option key={status}>{status}</option>)}</select></div>
            <p>{finding.detail}</p>
            <div className="source-quote"><span>ORIGINAL MESSAGE EVIDENCE</span>
              {finding.evidence
                ? <blockquote>{finding.evidence}</blockquote>
                : <p className="missing-evidence">{finding.status === "Missing" ? "No supporting phrase — this detail was not provided in the message." : "The analysis did not return a supporting message excerpt."}</p>}
            </div>
            <label className="finding-reviewed"><input type="checkbox" checked={Boolean(finding.reviewed)} onChange={(event) => onRequirementUpdate(project.id, finding.id, { reviewed: event.target.checked })}/> Mark this requirement reviewed</label>
          </div>
        </article>)}
      </div>}
      {analysis.status === "complete" && analysis.findings.length === 0 && <div className="surface-card analysis-state-card analysis-empty-state"><FileText size={18}/><div><strong>No requirements were returned.</strong><p>The analysis completed without extracting any findings from this request.</p></div></div>}
      {analysis.status === "pending" && <div className="surface-card analysis-state-card"><Sparkles size={18}/><div><strong>Analysis is pending.</strong><p>The analysis service isn't configured, so no findings are displayed. Your original request remains available below.</p></div></div>}
      {analysis.status === "loading" && <div className="surface-card analysis-state-card" role="status"><LoaderCircle size={18} className="analysis-spinner"/><div><strong>Analysing your client's request…</strong><p>We're checking the message for specified, unclear and missing details.</p><span className="analysis-typing-indicator" aria-hidden="true"><i/><i/><i/></span></div></div>}
      {analysis.status === "error" && <div className="surface-card analysis-state-card analysis-error-state" role="alert"><AlertCircle size={18}/><div><strong>We couldn't analyse this request.</strong><p>{analysis.message}</p><button className="analysis-retry" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button></div></div>}
      {analysis.status === "empty" && <div className="surface-card analysis-state-card analysis-error-state" role="alert"><AlertCircle size={18}/><div><strong>No client request is available.</strong><p>Go back and add the original client message before viewing analysis results.</p></div></div>}
    </section>
    <details className="surface-card analysis-original-card">
      <summary><span><FileText size={16}/> Original Client Message</span><ChevronDown size={15} className="original-message-chevron"/></summary>
      <pre>{project?.request || "No original client message is available."}</pre>
    </details>
    <div className="analysis-actions">
      <Button variant="outline" onClick={onBack} icon={ArrowLeft}>Back to Edit Request</Button>
      <Button onClick={onInitialDraft} icon={FileText} disabled={analysis.status !== "complete"}>
        {project?.initialDraft ? "Open Initial Draft" : "Generate Initial Draft"}
      </Button>
    </div>
  </>;
}

function ProjectOverview({ project, requirements, questionCount, onAnalyze, onQuestions, onBrief }) {
  const progress = requirements.length
    ? Math.round((requirements.filter((item) => item.reviewed).length / requirements.length) * 100)
    : 0;
  const openCount = requirements.filter((item) => item.status !== "Confirmed").length;
  return <>
    <button className="back-link" onClick={onBrief}><ArrowLeft size={15}/> Project workspace</button>
    <PageHeading eyebrow="PROJECT WORKSPACE" title={<>{project?.name || "Project overview"}</>} description={`${project?.client || "Client"} · Last updated ${formatProjectDate(project)}`} action={<Button onClick={onAnalyze} icon={Sparkles}>Review requirements</Button>}/>
    <div className="overview-grid">
      <div className="surface-card overview-main"><Eyebrow>PROJECT SNAPSHOT</Eyebrow><h2>Move from conversation<br/>to <em>clear decisions.</em></h2><p>Review what is known, identify what needs a decision and prepare a focused client conversation.</p><div className="overview-actions"><button onClick={onAnalyze}><FileCheck2 size={17}/><span><strong>Review requirements</strong><small>Confirmed, unclear and missing details</small></span><ArrowRight size={16}/></button><button onClick={onQuestions}><MessageCircle size={17}/><span><strong>Prepare questions</strong><small>Resolve open decisions with the client</small></span><ArrowRight size={16}/></button><button onClick={onBrief}><ClipboardList size={17}/><span><strong>View final brief</strong><small>Review scope and deliverables</small></span><ArrowRight size={16}/></button></div></div>
      <div className="surface-card overview-side"><Eyebrow>COMPLETION</Eyebrow><div className="progress-ring" style={{background:`conic-gradient(#10b981 0 ${progress}%,#252c27 ${progress}% 100%)`}}><div><strong>{progress}%</strong><small>progress</small></div></div><div className="ring-legend"><span><i className="legend-green"/> Reviewed</span><span><i className="legend-muted"/> Remaining</span></div><div className="side-divider"/><div className="mini-stat"><span>Requirements</span><strong>{String(requirements.length).padStart(2, "0")}</strong></div><div className="mini-stat"><span>Open decisions</span><strong>{String(openCount).padStart(2, "0")}</strong></div><div className="mini-stat"><span>Questions drafted</span><strong>{String(questionCount).padStart(2, "0")}</strong></div></div>
    </div>
  </>;
}

function EditableDocument({ html, onSave, ariaLabel, documentClass = "" }) {
  const editorRef = useRef(null);
  const timerRef = useRef(null);
  const isDirtyRef = useRef(false);
  const onSaveRef = useRef(onSave);
  const [dirty, setDirty] = useState(false);
  onSaveRef.current = onSave;

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return undefined;
    editor.innerHTML = sanitizeDocumentHtml(html);
    editor.querySelectorAll("h2, h3, h4, .document-top, .document-signoff, th, .document-status, input")
      .forEach((element) => element.setAttribute("contenteditable", "false"));
    editor.querySelectorAll(".initial-draft-section-content").forEach((element) => element.setAttribute("contenteditable", "true"));
    editor.querySelectorAll("[data-project-field=\"name\"]").forEach((element) => element.setAttribute("contenteditable", "true"));
    return () => window.clearTimeout(timerRef.current);
  }, []);

  const serialize = () => {
    if (!editorRef.current) return "";
    const clone = editorRef.current.cloneNode(true);
    clone.querySelectorAll('input[type="checkbox"]').forEach((input) => {
      if (input.checked) input.setAttribute("checked", "");
      else input.removeAttribute("checked");
    });
    return sanitizeDocumentHtml(clone.innerHTML);
  };

  const save = () => {
    window.clearTimeout(timerRef.current);
    if (!editorRef.current || !isDirtyRef.current) return;
    const nextHtml = serialize();
    isDirtyRef.current = false;
    setDirty(false);
    onSaveRef.current(nextHtml);
  };

  const handleInput = () => {
    isDirtyRef.current = true;
    setDirty(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(save, 500);
  };

  return <>
    <article
      ref={editorRef}
      className={`surface-card final-document a4-document editable-document ${documentClass}`.trim()}
      contentEditable={documentClass ? "false" : "true"}
      suppressContentEditableWarning
      role="textbox"
      aria-label={ariaLabel}
      aria-multiline="true"
      onInput={handleInput}
      onBlur={save}
    />
    <div className={`document-save-state ${dirty ? "is-saving" : "is-saved"}`} aria-live="polite"><span>{dirty ? "Saving edits…" : "Edits save automatically on this device."}</span><button type="button" onClick={save}>Save changes</button></div>
  </>;
}

function InitialDraft({ project, onSave, onBack, onQuestions }) {
  const draftHtml = project?.initialDraft?.html;
  return <>
    <button className="back-link" type="button" onClick={onBack}><ArrowLeft size={15}/> Back to Review Requirements</button>
    <PageHeading
      eyebrow="STAGE 01 / INITIAL DRAFT"
      title="Initial Project Draft"
      description="An editable A4 draft from the original client message and completed requirement analysis. Clarification questions are included without client answers."
      action={<span className="brief-status-indicator"><i/>Saved on this device</span>}
    />
    {draftHtml ? <EditableDocument key={project?.id || "initial-draft"} html={draftHtml} onSave={onSave} ariaLabel="Editable initial project draft" documentClass="initial-draft-document"/> : <div className="surface-card analysis-state-card"><AlertCircle size={18}/><div><strong>No initial draft has been generated.</strong><p>Complete the requirement analysis, then generate the draft from Review Requirements.</p></div></div>}
    <div className="document-actions">
      <Button variant="outline" onClick={() => window.print()} icon={FileText}>Export A4 PDF</Button>
      <Button onClick={onQuestions} icon={ArrowRight}>Continue to Clarification Questions</Button>
    </div>
  </>;
}

const QUESTION_CATEGORIES = ["Timeline", "Budget", "Design", "Functionality", "Content", "Technical Requirements"];

function Questions({ project, questions, setQuestions, addQuestion, focusQuestionId, onReanalyze, reanalyzing, reanalyzeError, onBack, onBrief }) {
  const answeredCount = questions.filter((question) => getQuestionStatus(question) === "Answered").length;
  const pendingCount = questions.filter((question) => getQuestionStatus(question) === "Pending").length;
  const furtherClarificationCount = questions.filter((question) => question.needsFurtherClarification).length;
  const analysisReady = Array.isArray(project?.analysis);
  const hasUnresolvedFindings = analysisReady && project.analysis.some((finding) => finding.status === "Unclear" || finding.status === "Missing");
  const updateQuestion = (id, key, value) => {
    setQuestions((old) => old.map((question) => {
      if (question.id !== id) return question;
      const updated = { ...question, [key]: value };
      if (key === "responseStatus") updated.responseStatus = value ? "Answered" : "Pending";
      return updated;
    }));
  };
  const hasAnsweredResponses = questions.some((question) => getQuestionStatus(question) === "Answered" && question.answer?.trim());
  const answersNeedAnalysis = hasUnanalysedAnswers(project, questions);

  useEffect(() => {
    if (!focusQuestionId) return;
    const frame = window.requestAnimationFrame(() => {
      const card = Array.from(document.querySelectorAll(".clarification-card"))
        .find((element) => element.dataset.questionId === String(focusQuestionId));
      card?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusQuestionId, questions]);

  return <>
    <button className="back-link" onClick={onBack}><ArrowLeft size={15}/> {project?.initialDraft ? "Back to Initial Draft" : "Back to Analysis"}</button>
    <PageHeading
      eyebrow="STAGE 02 / CLARIFICATION RESPONSES"
      title="Clarification Questions"
      description="Record the real responses received from your client. Answers are never generated automatically."
      action={<Button variant="outline" onClick={() => window.print()} icon={FileText}>Export A4 PDF</Button>}
    />
    <div className="questions-project-name"><span>PROJECT</span><strong>{project?.name || "Untitled brief"}</strong></div>
    <div className="print-document-heading"><strong>Clarification Questions</strong><span>{project?.name || "Untitled brief"} · {questions.length} total questions</span></div>
    <div className="questions-overview">
      <div className="question-stat surface-card"><span>TOTAL QUESTIONS</span><strong>{questions.length}</strong></div>
      <div className="question-stat surface-card answered"><span>ANSWERED</span><strong>{answeredCount}</strong></div>
      <div className="question-stat surface-card pending"><span>PENDING</span><strong>{pendingCount}</strong></div>
      <div className="question-stat surface-card needs-clarification"><span>NEEDS FURTHER CLARIFICATION</span><strong>{furtherClarificationCount}</strong></div>
    </div>
    <section className="questions-section">
      <div className="questions-section-heading">
        <div><Eyebrow>CLIENT FOLLOW-UP</Eyebrow><h2>Questions to Ask Your Client</h2></div>
        <Button onClick={addQuestion} icon={Plus}>Add Custom Question</Button>
      </div>
      {!analysisReady && project?.analysisStatus === "loading" && <div className="question-state-card surface-card" role="status"><LoaderCircle className="analysis-spinner" size={17}/><span>Analysis is still running. Generated questions will appear when it completes.</span></div>}
      {!analysisReady && project?.analysisStatus === "error" && <div className="question-state-card question-state-error surface-card" role="alert"><AlertCircle size={17}/><span>Analysis failed, so no generated questions are available. You can add custom questions or go back to retry.</span></div>}
      {!analysisReady && project?.analysisStatus === "empty" && <div className="question-state-card question-state-error surface-card" role="alert"><AlertCircle size={17}/><span>No original client request is available, so no generated questions can be created.</span></div>}
      {!analysisReady && !["loading", "error", "empty"].includes(project?.analysisStatus) && <div className="question-state-card surface-card"><Sparkles size={17}/><span>Analysis is pending. No generated questions are shown until there are actual Unclear or Missing findings. You can add your own questions in the meantime.</span></div>}
      {analysisReady && questions.length === 0 && <div className="question-state-card surface-card"><Check size={17}/><span>{hasUnresolvedFindings ? "No questions are currently listed, although the analysis found details that may need follow-up. Add a custom question or return to review the findings." : "No clarification questions are needed based on the current analysis. You can still add a custom question."}</span></div>}
      {questions.length > 0 && <div className="question-cards">
        {questions.map((question, index) => {
          const isCustom = question.source === "custom";
          const status = getQuestionStatus(question);
          return <article className="surface-card clarification-card" key={question.id} data-question-id={question.id}>
            <div className="clarification-card-top">
              <span className="question-number">QUESTION {String(index + 1).padStart(2, "0")}</span>
              <span className={`question-origin ${isCustom ? "origin-custom" : "origin-analysis"}`}>{isCustom ? "CUSTOM" : "FROM ANALYSIS"}</span>
              <StatusPill status={status}/>
            </div>
            <div className="clarification-fields">
              <label className="clarification-field question-text-field">Question to ask
                {isCustom
                  ? <textarea rows={2} value={question.text || ""} onChange={(event) => updateQuestion(question.id, "text", event.target.value)} placeholder="Write the question you want to ask the client..."/>
                  : <div className="question-readonly-content">{question.text}</div>}
              </label>
              <label className="clarification-field">Category
                {isCustom
                  ? <select value={QUESTION_CATEGORIES.includes(question.category) ? question.category : "Functionality"} onChange={(event) => updateQuestion(question.id, "category", event.target.value)}>
                    {QUESTION_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
                  </select>
                  : <div className="question-readonly-content">{question.category || "Functionality"}</div>}
              </label>
            </div>
            {!isCustom && <div className="question-rationale"><strong>RELATED REQUIREMENT</strong><p>{question.sourceFindingTitle || "No related requirement was returned."}</p><strong>WHY THIS NEEDS TO BE ASKED</strong><p>{question.rationale || "Reason not provided by analysis."}</p></div>}
            {isCustom && <label className="clarification-field question-rationale-field">Why this needs to be asked
              <textarea rows={2} value={question.rationale || ""} onChange={(event) => updateQuestion(question.id, "rationale", event.target.value)} placeholder="Explain what detail this question will clarify..."/>
            </label>}
            <label className="clarification-field answer-field">Client response
              <textarea rows={3} value={question.answer || ""} onChange={(event) => updateQuestion(question.id, "answer", event.target.value)} placeholder="Record the answer you received from the client..."/>
            </label>
            <label className="question-answered-toggle"><input type="checkbox" checked={status === "Answered"} onChange={(event) => updateQuestion(question.id, "responseStatus", event.target.checked)}/><span><strong>Mark as Answered</strong><small>Client response is recorded but remains unverified.</small></span></label>
            <div className="question-print-content">
              <h3>Clarification {String(index + 1).padStart(2, "0")}</h3>
              <p><strong>Question:</strong> {question.text || "Question not written yet."}</p>
              <p><strong>Category:</strong> {question.category || "Functionality"}</p>
              {question.rationale && <p><strong>Reason for asking:</strong> {question.rationale}</p>}
              <p><strong>Client response ({status}):</strong> {hasQuestionAnswer(question) ? question.answer : "No response recorded."}</p>
            </div>
          </article>;
        })}
      </div>}
    </section>
    <section className="questions-section further-clarification-section">
      <div className="questions-section-heading"><div><Eyebrow>FREELANCER REVIEW</Eyebrow><h2>Needs Further Clarification</h2><p>Select every question whose requirement or response still needs follow-up. This is separate from whether the client has answered it.</p></div></div>
      {questions.length ? <div className="further-clarification-list">{questions.map((question, index) => <label className="further-clarification-item surface-card" key={`further-${question.id}`}><input type="checkbox" checked={Boolean(question.needsFurtherClarification)} onChange={(event) => updateQuestion(question.id, "needsFurtherClarification", event.target.checked)}/><span><strong>{question.category || "Functionality"}</strong><small>Question {String(index + 1).padStart(2, "0")} · {question.source === "custom" ? "Custom" : "AI generated"}</small><span>{question.text || "Question not written yet."}</span></span></label>)}</div> : <div className="question-state-card surface-card">Add or generate clarification questions to review them here.</div>}
    </section>
    <div className="question-actions">
      <Button variant="outline" onClick={onReanalyze} icon={Sparkles} disabled={!hasAnsweredResponses || reanalyzing}>{reanalyzing ? "Reanalysing…" : "Reanalyse with Client Answers"}</Button>
      <Button variant="outline" onClick={onBack} icon={ArrowLeft}>{project?.initialDraft ? "Back to Initial Draft" : "Back to Analysis"}</Button>
      <Button onClick={onBrief} icon={ArrowRight} disabled={answersNeedAnalysis}>Generate Project Brief</Button>
    </div>
    {answersNeedAnalysis && <div className="question-state-card surface-card" role="status">The client answers have changed since the last analysis. Reanalyse them before generating the Final Brief.</div>}
    {reanalyzeError && <div className="question-state-card question-state-error surface-card" role="alert"><AlertCircle size={17}/><span>{reanalyzeError}</span></div>}
  </>;
}

function ClientPortal({ questions, setQuestions, notify }) {
  const [submitted,setSubmitted] = useState(false);
  return <div className="client-page"><div className="client-brand"><div className="brand-mark"><CommandMark/></div> brief<span className="brand-light">ready</span></div><div className="client-form surface-card"><Eyebrow dot>CLIENT CLARIFICATION</Eyebrow><h1>A few details to<br/><em>get us aligned.</em></h1><p>Your answers help review the project scope. They are stored in this browser and remain unverified until the project owner reviews them.</p>{submitted?<div className="success-state"><div><CheckCheck size={25}/></div><h2>Responses saved.</h2><p>Your answers are saved in this browser for this project.</p></div>:<form onSubmit={e=>{e.preventDefault();setSubmitted(true);notify("Responses saved on this device.");}}>{questions.map((q,i)=><label className="client-question" key={q.id}><span>QUESTION {String(i+1).padStart(2,"0")} <i className={`priority-${(q.priority || "Normal").toLowerCase()}`}>{q.priority || "Normal"} PRIORITY</i></span><strong>{q.text}</strong><textarea rows={3} value={q.answer || ""} placeholder="Type your answer here..." onChange={e=>setQuestions(old=>old.map(x=>x.id===q.id?{...x,answer:e.target.value}:x))}/></label>)}<Button type="submit" icon={ArrowRight}>Save responses</Button></form>}<div className="client-privacy"><ShieldCheck size={13}/> Responses are not sent to a remote project account.</div></div><div className="client-bottom">POWERED BY BRIEFREADY <span>CLARITY BEFORE YOU CREATE</span></div></div>;
}

function FinalBrief({ project, requirements, questions, deliverables, onDocumentSave, onBack, onSave }) {
  const analysisReady = Array.isArray(project?.analysis);
  const briefData = project?.initialDraft?.data ? {
    ...project.briefData,
    description: project.initialDraft.data.overview,
    objectives: project.initialDraft.data.objectives,
    scope: project.initialDraft.data.scope,
    deliverables: project.initialDraft.data.deliverables,
    timeline: project.initialDraft.data.timeline,
    budget: project.initialDraft.data.budget,
  } : project?.briefData || {};
  const unresolvedCount = requirements.filter((requirement) => requirement.status !== "Confirmed").length;
  const documentHtml = project?.finalDraft?.html || createFinalDraftHtml(project, requirements, questions, deliverables);

  return <>
    <button className="back-link" type="button" onClick={onBack}><ArrowLeft size={15}/> Back to clarification questions</button>
    <PageHeading
      eyebrow="STAGE 03 / FINAL PROJECT BRIEF"
      title="Your Project Brief"
      description="The initial analysis and draft, together with the actual responses recorded by the freelancer."
      action={<span className="brief-status-indicator"><i/>Draft</span>}
    />
    <div className="brief-completion-overview">
      <div className="brief-completion-stat"><span>REQUIREMENTS</span><strong>{analysisReady ? requirements.length : "—"}</strong></div>
      <div className="brief-completion-stat confirmed"><span>CONFIRMED</span><strong>{requirements.filter((requirement) => requirement.status === "Confirmed").length}</strong></div>
      <div className="brief-completion-stat unresolved"><span>OPEN REQUIREMENTS</span><strong>{unresolvedCount}</strong></div>
      <div className="brief-completion-stat deliverable-total"><span>DELIVERABLES</span><strong>{deliverables.length}</strong></div>
    </div>
    <div className="brief-toolbar"><span><FileCheck2 size={15}/> PROJECT BRIEF / DRAFT</span><span className="draft-label">{questions.filter((question) => getQuestionStatus(question) !== "Answered").length} pending clarification questions</span></div>
    {analysisReady
      ? <EditableDocument html={documentHtml} onSave={onDocumentSave} ariaLabel="Editable final project brief"/>
      : <div className="surface-card analysis-state-card"><AlertCircle size={18}/><div><strong>Requirement analysis is not complete.</strong><p>Complete the actual project analysis before creating a final brief.</p></div></div>}
    <div className="final-brief-actions">
      <span>Review outstanding requirements and client responses before sharing this brief.</span>
      <div className="brief-page-actions">
        <Button variant="outline" onClick={onSave} icon={CheckCheck}>Save Changes</Button>
        <Button onClick={() => window.print()} icon={FileText}>Export A4 PDF</Button>
      </div>
    </div>
  </>;
}

export default App;
