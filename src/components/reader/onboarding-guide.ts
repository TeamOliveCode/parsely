export interface OnboardingStep {
  targetId: string;
  title: string;
  description: string;
  position: 'top' | 'bottom' | 'left' | 'right';
}

export class OnboardingGuide {
  private shadowRoot: ShadowRoot;
  private currentStep: number = 0;
  private onCompleteCallback: (() => void) | null = null;
  private isActive: boolean = false;

  private steps: OnboardingStep[] = [
    {
      targetId: 'paragraph-container',
      title: 'One page at a time',
      description:
        'Arrow keys, Space or a click turn the page. Select a passage to highlight it, copy it or add a note.',
      position: 'bottom',
    },
    {
      targetId: 'section-btn',
      title: 'See more at once',
      description:
        'Turn on whole sections to read paragraphs together with their lists. V switches back and forth.',
      position: 'bottom',
    },
    {
      targetId: 'page-map',
      title: 'Where you are',
      description: 'Each line is a page of the article. Click one to go there.',
      position: 'left',
    },
    {
      targetId: 'settings-btn',
      title: 'Make it comfortable',
      description: 'Dimming, text size, width and typeface are here.',
      position: 'bottom',
    },
  ];

  constructor(shadowRoot: ShadowRoot) {
    this.shadowRoot = shadowRoot;
  }

  public getStyles(): string {
    return `
      .onboarding-tooltip {
        position: fixed; width: 280px; box-sizing: border-box; padding: 18px 20px 14px; z-index: 9999;
        background: var(--text); color: #23261f; border-radius: 6px;
        box-shadow: 0 18px 50px rgba(0, 0, 0, 0.45);
        opacity: 0; pointer-events: none; transition: opacity 0.2s ease;
      }
      .onboarding-tooltip.visible { opacity: 1; pointer-events: auto; }
      .tooltip-title { font-size: 15px; font-weight: 600; margin-bottom: 4px; }
      .tooltip-description { font-size: 14px; line-height: 1.55; margin-bottom: 14px; }
      .tooltip-footer { display: flex; align-items: center; gap: 18px; }
      .tooltip-step { flex: 1; color: rgba(35, 38, 31, 0.6); font-variant-numeric: tabular-nums; }
      .tooltip-skip { color: rgba(35, 38, 31, 0.7); }
      .tooltip-next { padding: 6px 14px; border-radius: 4px; background: var(--stem); color: #fff; font-weight: 600; }
      .onboarding-tooltip :focus-visible { outline-color: var(--stem); }
      .onboarding-highlight {
        position: fixed; z-index: 9998; pointer-events: none; border-radius: 6px;
        border: 1px solid var(--text); opacity: 0; transition: opacity 0.2s ease;
      }
      .onboarding-highlight.visible { opacity: 0.7; }
    `;
  }

  public getHTML(): string {
    return `
      <div class="onboarding-highlight" id="onboarding-highlight"></div>
      <div class="onboarding-tooltip" id="onboarding-tooltip">
        <div class="tooltip-title" id="tooltip-title"></div>
        <div class="tooltip-description" id="tooltip-description"></div>
        <div class="tooltip-footer">
          <span class="tooltip-step" id="tooltip-step"></span>
          <button class="tooltip-skip" id="tooltip-skip">Skip</button>
          <button class="tooltip-next" id="tooltip-next">Next</button>
        </div>
      </div>
    `;
  }

  public setup(): void {
    const skipBtn = this.shadowRoot.getElementById('tooltip-skip');
    const nextBtn = this.shadowRoot.getElementById('tooltip-next');

    skipBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.complete();
    });

    nextBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.nextStep();
    });
  }

  private getElementRect(elementId: string): DOMRect | null {
    const element = this.shadowRoot.getElementById(elementId);
    if (!element) return null;
    return element.getBoundingClientRect();
  }

  /** The page changed under the guide: keep the outline on its target. */
  public refresh(): void {
    this.updateStep();
  }

  private updateStep(): void {
    if (!this.isActive) return;

    const step = this.steps[this.currentStep];
    const rect = this.getElementRect(step.targetId);

    if (!rect || rect.width === 0) {
      setTimeout(() => this.updateStep(), 100);
      return;
    }

    const padding = step.targetId === 'paragraph-container' ? 16 : 8;

    // Update highlight position
    const highlight = this.shadowRoot.getElementById('onboarding-highlight');
    if (highlight) {
      highlight.style.top = `${rect.top - padding}px`;
      highlight.style.left = `${rect.left - padding}px`;
      highlight.style.width = `${rect.width + padding * 2}px`;
      highlight.style.height = `${rect.height + padding * 2}px`;
    }

    // Update tooltip
    this.updateTooltip(step, rect, padding);

    // Update button text
    const nextBtn = this.shadowRoot.getElementById('tooltip-next');
    if (nextBtn) {
      nextBtn.textContent = this.currentStep === this.steps.length - 1 ? 'Start reading' : 'Next';
    }
  }

  private updateTooltip(step: OnboardingStep, rect: DOMRect, padding: number): void {
    const tooltip = this.shadowRoot.getElementById('onboarding-tooltip');
    const stepEl = this.shadowRoot.getElementById('tooltip-step');
    const titleEl = this.shadowRoot.getElementById('tooltip-title');
    const descEl = this.shadowRoot.getElementById('tooltip-description');

    if (!tooltip) return;

    // Update content
    if (stepEl) stepEl.textContent = `${this.currentStep + 1} of ${this.steps.length}`;
    if (titleEl) titleEl.textContent = step.title;
    if (descEl) descEl.textContent = step.description;

    // Calculate position
    const tooltipWidth = 280;
    const tooltipHeight = 160;
    const gap = 16;

    const targetTop = rect.top - padding;
    const targetLeft = rect.left - padding;
    const targetWidth = rect.width + padding * 2;
    const targetHeight = rect.height + padding * 2;
    const targetCenterX = targetLeft + targetWidth / 2;
    const targetCenterY = targetTop + targetHeight / 2;

    let tooltipTop: number;
    let tooltipLeft: number;

    // Position tooltip so it doesn't overlap with the target
    // 'bottom' = tooltip appears ABOVE the target (tooltip is at bottom of available space)
    // 'top' = tooltip appears BELOW the target
    // 'left' = tooltip appears to the LEFT of target
    // 'right' = tooltip appears to the RIGHT of target
    switch (step.position) {
      case 'top':
        // Tooltip below the target
        tooltipTop = targetTop + targetHeight + gap;
        tooltipLeft = targetCenterX - tooltipWidth / 2;
        break;
      case 'bottom':
        // Tooltip above the target
        tooltipTop = targetTop - tooltipHeight - gap;
        tooltipLeft = targetCenterX - tooltipWidth / 2;
        break;
      case 'left':
        // Tooltip to the left of target
        tooltipTop = targetCenterY - tooltipHeight / 2;
        tooltipLeft = targetLeft - tooltipWidth - gap;
        break;
      case 'right':
        // Tooltip to the right of target
        tooltipTop = targetCenterY - tooltipHeight / 2;
        tooltipLeft = targetLeft + targetWidth + gap;
        break;
    }

    // Keep within viewport
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    tooltipLeft = Math.max(16, Math.min(tooltipLeft, vw - tooltipWidth - 16));
    tooltipTop = Math.max(16, Math.min(tooltipTop, vh - tooltipHeight - 16));

    tooltip.style.top = `${tooltipTop}px`;
    tooltip.style.left = `${tooltipLeft}px`;
  }

  private nextStep(): void {
    if (this.currentStep < this.steps.length - 1) {
      this.currentStep++;
      this.updateStep();
    } else {
      this.complete();
    }
  }

  private complete(): void {
    this.hide();
    if (this.onCompleteCallback) {
      this.onCompleteCallback();
    }
  }

  public show(): void {
    if (this.isActive) return;
    this.isActive = true;
    this.currentStep = 0;
    // Leave out controls this reader does not have (PDFs have no sections)
    this.steps = this.steps.filter(
      ({ targetId }) => this.shadowRoot.getElementById(targetId)?.style.display !== 'none'
    );

    const highlight = this.shadowRoot.getElementById('onboarding-highlight');
    const tooltip = this.shadowRoot.getElementById('onboarding-tooltip');

    setTimeout(() => {
      this.updateStep();
      highlight?.classList.add('visible');
      tooltip?.classList.add('visible');
    }, 400);
  }

  public hide(): void {
    this.isActive = false;
    const highlight = this.shadowRoot.getElementById('onboarding-highlight');
    const tooltip = this.shadowRoot.getElementById('onboarding-tooltip');
    highlight?.classList.remove('visible');
    tooltip?.classList.remove('visible');
  }

  public onComplete(callback: () => void): void {
    this.onCompleteCallback = callback;
  }
}
