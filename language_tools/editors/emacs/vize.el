;;; vize.el --- Eglot integration for Vize -*- lexical-binding: t; -*-

;; Copyright (C) Vize contributors
;; SPDX-License-Identifier: MIT

;;; Commentary:

;; Configure the Vize language server for Eglot.

;;; Code:

(defgroup vize nil
  "Vize language server integration."
  :group 'tools
  :prefix "vize-")

(defun vize--default-command ()
  "Start `vize-lsp' when it is installed, else `vize lsp'.
The language server alone is installed beside `vize'; starting it directly
leaves no `vize lsp' process in between.  Windows npm shims are not
executables, so there only `vize-lsp.exe' counts."
  (let ((server (executable-find "vize-lsp")))
    (if (and server
             (or (not (eq system-type 'windows-nt))
                 (string-suffix-p ".exe" server t)))
        (list "vize-lsp")
      (list "vize" "lsp"))))

(defcustom vize-eglot-command (vize--default-command)
  "Command used to start the Vize language server."
  :type '(repeat string)
  :group 'vize)

(defcustom vize-eglot-profile nil
  "Vize feature override for Eglot; nil uses the project's settings."
  :type '(choice (const :tag "Project settings" nil)
                 (const :tag "Lint only" lint)
                 (const :tag "Recommended" recommended)
                 (const :tag "Off" off))
  :group 'vize)

(defcustom vize-eglot-major-modes
  '(vue-mode vue-ts-mode web-mode vize-vue-mode vize-art-vue-mode)
  "Major modes that should start the Vize language server."
  :type '(repeat symbol)
  :group 'vize)

(defconst vize--feature-keys
  '(:enabled :nativeLinkedEditing :diagnostics :lint
    :typecheck :editor :ecosystem :optionsApi
    :legacyVue2 :completion :signatureHelp :hover
    :definition :references :documentSymbols :workspaceSymbols
    :codeActions :rename :formatting :codeLens
    :semanticTokens :documentLinks :foldingRanges :inlayHints
    :fileRename :autoInsert :corsa :tsgo
    :crossFile)
  "Public feature overrides accepted by the Vize language server.")

(defun vize--exclusive-profile (lint-only)
  "Disable every feature, enabling only lint diagnostics when LINT-ONLY is non-nil."
  (let (options)
    (dolist (key vize--feature-keys)
      (setq options (append options (list key :json-false))))
    (setq options (plist-put options :enabled (if lint-only t :json-false)))
    (plist-put options :lint (if lint-only t :json-false))))

(defconst vize--profiles
  `((lint . ,(vize--exclusive-profile t))
    (off . ,(vize--exclusive-profile nil))
    (recommended . (:editor t :ecosystem t :lint t :typecheck t)))
  "Vize initialization option profiles.")

;;;###autoload
(define-derived-mode vize-vue-mode prog-mode "Vue"
  "Fallback major mode for Vue single-file components.")

;;;###autoload
(define-derived-mode vize-art-vue-mode prog-mode "Art Vue"
  "Fallback major mode for Art Vue single-file components.")

;;;###autoload
(add-to-list 'auto-mode-alist '("\\.vue\\'" . vize-vue-mode))

;;;###autoload
(add-to-list 'auto-mode-alist '("\\.art\\.vue\\'" . vize-art-vue-mode))

(defun vize-profile-options (&optional profile)
  "Return initialization options for PROFILE."
  (let* ((profile (or profile vize-eglot-profile))
         (entry (assq profile vize--profiles)))
    (unless (or (null profile) entry)
      (error "Unknown Vize profile: %S" profile))
    (copy-tree (cdr entry))))

(defun vize-eglot-server-program (&optional profile)
  "Return an `eglot-server-programs' value for PROFILE."
  (let ((command (copy-sequence vize-eglot-command))
        (options (vize-profile-options profile)))
    (if options
        (append command (list :initializationOptions options))
      command)))

;;;###autoload
(defun vize-setup-eglot (&optional profile)
  "Register Vize with Eglot for PROFILE."
  (interactive)
  (with-eval-after-load 'eglot
    (dolist (mode vize-eglot-major-modes)
      ;; Eglot derives "vize-vue" and "vue-ts" from these mode names.
      ;; Component renames require a document opened as Vue.
      (let ((key (if (memq mode '(vize-vue-mode vue-ts-mode))
                     (list (list mode :language-id "vue"))
                   mode)))
        (add-to-list 'eglot-server-programs
                     (cons key (vize-eglot-server-program profile)))))))

(provide 'vize)

;;; vize.el ends here
