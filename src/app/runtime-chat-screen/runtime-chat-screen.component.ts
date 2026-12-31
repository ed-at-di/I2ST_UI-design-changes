import {CommonModule} from '@angular/common';
import {
  AfterViewChecked,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  CircleAlert,
  Clock3,
  FileSpreadsheet,
  Gauge,
  LoaderCircle,
  LogOut,
  LucideAngularModule,
  MessageSquareText,
  Mic,
  MicOff,
  MonitorOff,
  PanelRightClose,
  PanelRightOpen,
  Send,
  Square,
  UserRound,
  Volume2,
  VolumeX
} from 'lucide-angular';
import {SpeechToTextService} from '../core/chat/speech-to-text.service';
import {TextToSpeechService} from '../core/chat/text-to-speech.service';
import {AnyRecord, AvatarEmotionFields, AvatarEmotionState, AvatarRenderState, ChatMessage, Health, Session, UNITY_RENDER_DEFAULTS, readAvatarConfiguration} from '../core/models';
import {formatLatency} from '../core/scenario-utils';
import {EMOTIONS, EmotionScores} from '../core/scenario/case-emotion';
import {EmotionWheelComponent} from './emotion-wheel.component';
import {protectHtmlTextControlsFromUnityKeyboardCapture} from './unity-keyboard-boundary';
import {v5StagesFromScenario} from '../core/chat/v5-case-contract';

interface UnityInstance {
    SendMessage(
        objectName: string,
        methodName: string,
        value?: string | number
    ): void;

    Quit(): Promise<void>;
}

type UnityLoader = (
    canvas: HTMLCanvasElement,
    config: Record<string, unknown>,
    onProgress?: (progress: number) => void
) => Promise<UnityInstance>;

function clampEmotionScore(value: number | undefined): number {
    if (typeof value !== 'number' || Number.isNaN(value)) return 0;
    return Math.max(0, Math.min(1, value));
}

function formatTime(value: Date | string | number = new Date()): string {
    return new Intl.DateTimeFormat(undefined, {hour: 'numeric', minute: '2-digit'}).format(new Date(value));
}

@Component({
    selector: 'app-runtime-chat-screen',
    standalone: true,
    imports: [CommonModule, FormsModule, LucideAngularModule, EmotionWheelComponent],
    templateUrl: './runtime-chat-screen.component.html',
    styleUrl: './runtime-chat-screen.component.css',
})
export class RuntimeChatScreenComponent implements AfterViewChecked, OnChanges, OnDestroy, OnInit {
    @Input() busy = false;
    @Input() error = '';
    @Input() health: Health = {ok: false, sessions: 0};
    @Input() input = '';
    @Input() messages: ChatMessage[] = [];
    @Input() nextStageLabel = '';
    @Input() scenario: AnyRecord | null = null;
    @Input() session: Session | null = null;
    @Input() status = '';

    @Output() inputChange = new EventEmitter<string>();
    @Output() exportScenario = new EventEmitter<void>();
    @Output() endSession = new EventEmitter<void>();
    @Output() sendTurn = new EventEmitter<void>();
    @ViewChild('unityCanvas')
    unityCanvas!: ElementRef<HTMLCanvasElement>;
    unityLoaded = false;
    unityStatus = 'Loading avatar...';
    unityError = '';
    avatarConfigured = false;
    avatarConfigurationNotice = '';
    listening = false;
    startingListening = false;
    voiceError = '';
    showDetails = false;
    showMind = true;
    showTranscript = true;
    readonly icons = {
        ArrowRight,
        Bot,
        CheckCircle2,
        CircleAlert,
        Clock3,
        FileSpreadsheet,
        Gauge,
        LoaderCircle,
        LogOut,
        MessageSquareText,
        Mic,
        MicOff,
        MonitorOff,
        PanelRightClose,
        PanelRightOpen,
        Send,
        Square,
        UserRound,
        Volume2,
        VolumeX
    };
    readonly formatLatency = formatLatency;
    readonly formatTime = formatTime;
    @ViewChild('composerInput') private composerInput?: ElementRef<HTMLTextAreaElement>;
    @ViewChild('drawerLauncher') private drawerLauncher?: ElementRef<HTMLButtonElement>;
    @ViewChild('drawerClose') private drawerClose?: ElementRef<HTMLButtonElement>;
    @ViewChild('transcript') private transcript?: ElementRef<HTMLElement>;
    private unityInstance: UnityInstance | null = null;
    private unityEmotion: { label: string; intensity: number } | null = null;
    private unityAppearanceKey = '';
    private unityDestroyed = false;
    private removeUnityKeyboardBoundary: () => void = () => {};
    private removeUnitySpeechBridge: () => void = () => {};
    private lastScrolledCount = -1;
    private lastSpokenMessageKey = '';

    constructor(readonly textToSpeech: TextToSpeechService, readonly speechToText: SpeechToTextService) {
    }

    ngOnInit(): void {
        this.removeUnitySpeechBridge = this.textToSpeech.installUnityBridge(() => this.session?.session_id);
        console.log('busy', this.busy, 'session', this.session);
    }

    ngAfterViewInit(): void {
        this.removeUnityKeyboardBoundary = protectHtmlTextControlsFromUnityKeyboardCapture(document, event => {
            if (event.target === this.composerInput?.nativeElement) this.onComposerKeydown(event);
        });
        if (document.documentElement?.dataset?.['designPreview']) {
            this.unityStatus = 'Text-only design preview';
        } else {
            void this.loadUnity();
        }
    }

    get avatarName(): string {
        return this.scenario?.['avatar_name'] || this.roleLabel;
    }

    get avatarTurns(): number {
        return this.messages.filter((item) => item.role === 'avatar').length;
    }

    get traineeTurns(): number {
        return this.messages.filter((item) => item.role === 'trainee').length;
    }

    get roleLabel(): string {
        return this.scenario?.['role'] || this.scenario?.['preview']?.['chatbotRole'] || 'Roleplay Avatar';
    }

    get activeStageIndex(): number {
        return this.session?.stageIndex || 0;
    }

    get calls(): {roleLabel: string; characterName: string}[] {
        const stages = this.scenario ? v5StagesFromScenario(this.scenario) : [];
        if (stages.length) return stages.map((stage, index) => ({
            roleLabel: stage.roleLabel,
            characterName: index === this.activeStageIndex ? this.avatarName : stage.roleLabel,
        }));
        return Array.from({length: this.session?.stageCount || 1}, (_, index) => ({
            roleLabel: index === this.activeStageIndex ? this.roleLabel : 'Character',
            characterName: index === this.activeStageIndex ? this.avatarName : 'Character',
        }));
    }

    setDetails(open: boolean): void {
        this.showDetails = open;
        this.lastScrolledCount = -1;
        requestAnimationFrame(() => (open ? this.drawerClose : this.drawerLauncher)?.nativeElement.focus());
    }

    get scenarioTitle(): string {
        return this.scenario?.['title'] || this.scenario?.['scenario_name'] || this.avatarName;
    }

    get latestAvatarText(): string {
        return this.latestAvatar?.text || 'The avatar response will appear here when the roleplay begins.';
    }

    replyNoticeText(notice: ChatMessage['replyNotice']): string {
        switch (notice) {
            case 'model_refusal':
                return 'The model declined this request. You can ask about another part of the case.';
            case 'content_filtered':
                return 'The content filter stopped this reply. You can ask about another part of the case.';
            case 'detail_filtered':
                return 'That detail couldn’t be shown. You can ask what happened in general, who was present, or how it affected the character.';
            default:
                return '';
        }
    }

    get latestAvatar(): ChatMessage | undefined {
        return [...this.messages].reverse().find((message) => message.role === 'avatar');
    }

    get avatarState(): AvatarRenderState {
        const apiState = this.latestAvatar?.avatarState || this.session?.avatarState;
        if (apiState) return apiState;
        return {availability: this.busy ? 'loading' : 'unavailable'};
    }

    get avatarStatusLabel(): string {
        const state = this.avatarState;
        if (state.availability === 'loading') return 'Avatar renderer loading';
        if (state.availability === 'error') return 'Avatar renderer error';
        if (state.availability === 'unavailable') return 'Avatar renderer unavailable';
        if (state.speaking) return 'Avatar speaking';
        if (state.listening) return 'Avatar listening';
        if (state.expression) return `Expression: ${state.expression}`;
        return 'Avatar renderer ready';
    }

    get avatarStatusDetail(): string {
        const state = this.avatarState;
        if (state.message) return state.message;
        if (state.availability === 'unavailable') return 'Text roleplay remains available.';
        return '';
    }

    get avatarStatusIcon() {
        switch (this.avatarState.availability) {
            case 'loading':
                return this.icons.LoaderCircle;
            case 'error':
                return this.icons.CircleAlert;
            case 'unavailable':
                return this.icons.MonitorOff;
            default:
                return this.icons.Bot;
        }
    }

    private get emotionFields(): AvatarEmotionFields | null {
        const latest = this.latestAvatar;
        return latest?.emotionState ? latest : this.session;
    }

    get emotionState(): AvatarEmotionState | undefined {
        return this.emotionFields?.emotionState;
    }

    get avatarExpression(): AvatarEmotionFields['avatarExpression'] {
        return this.emotionFields?.avatarExpression;
    }

    get expressionNote(): string {
        const expression = this.avatarExpression;
        if (!expression) return '';
        if (expression.reason === 'unsupported') {
            return this.currentEmotion === 'Anticipation'
                ? 'Avatar neutral · Anticipation has no animation'
                : `Avatar neutral · Holding Anticipation (no animation) · Highest score ${this.currentEmotion}`;
        }
        if (expression.reason === 'neutral') return 'Avatar neutral';
        const label = this.emotionLabel(expression.emotion);
        const leader = this.currentEmotion;
        const intensity = Math.round(expression.intensity * 100);
        if (expression.reason === 'held') return `Avatar holding ${label} at ${intensity}% · Highest score ${leader}`;
        if (expression.intensityHeld) return `Avatar holding ${label} at ${intensity}% · Score change is small`;
        return `Avatar expression ${label} at ${intensity}%`;
    }

    private emotionLabel(key: keyof AvatarEmotionState | null | undefined): string | null {
        return EMOTIONS.find(emotion => emotion.key === key)?.label ?? null;
    }

    get wheelScores(): EmotionScores | null {
        const state = this.emotionState;
        if (!state || !EMOTIONS.some(({key}) => typeof state[key] === 'number' && Number.isFinite(state[key]))) {
            return null;
        }
        return Object.fromEntries(EMOTIONS.map(({key}) => [key, clampEmotionScore(state[key])])) as EmotionScores;
    }

    get currentEmotion(): string | null {
        const dominant = this.emotionFields?.dominantEmotion;
        return dominant === undefined ? this.strongestEmotion()?.label ?? null : this.emotionLabel(dominant);
    }

    private strongestEmotion(): { label: string; intensity: number } | null {
        const scores = this.wheelScores;
        if (!scores) return null;
        const strongest = EMOTIONS.reduce((peak, emotion) => scores[emotion.key] > scores[peak.key] ? emotion : peak);
        const intensity = scores[strongest.key];
        return intensity > 0 ? {label: strongest.label, intensity} : null;
    }


    toggleListening(): void {
        if (this.speechToText.stopping) return;
        this.voiceError = '';
        if (this.listening) {
            this.speechToText.finish();
            return;
        }
        if (this.startingListening) {
            this.stopListening();
            return;
        }
        if (this.busy || !this.session?.session_id) return;
        if (!this.speechToText.supported) {
            this.voiceError = 'Speech input is not supported by this browser. You can continue typing your response.';
            return;
        }
        this.textToSpeech.stop();
        this.startingListening = true;
        const started = this.speechToText.start(
            this.input,
            (value) => {
                this.input = value;
                this.inputChange.emit(value);
            },
            (message) => {
                this.voiceError = message;
                this.listening = false;
                this.startingListening = false;
            },
            () => {
                this.listening = false;
                this.startingListening = false;
            },
            () => {
                this.startingListening = false;
                this.listening = true;
            },
        );
        if (!started) {
            this.startingListening = false;
            this.voiceError = 'Speech input could not start. Try again or type your response.';
        }
    }

    stopListening(): void {
        if (this.listening || this.startingListening) this.speechToText.stop();
        this.listening = false;
        this.startingListening = false;
    }

    onInputChange(value: string): void {
        this.stopListening();
        this.input = value;
        this.inputChange.emit(value);
    }

    onSubmit(): void {
        if (this.busy || this.speechToText.stopping || !this.session?.session_id || !this.input.trim()) return;
        this.stopListening();
        this.sendTurn.emit();
    }

    onEndSession(): void {
        this.stopListening();
        this.endSession.emit();
    }

    toggleSpeech(): void {
        if (!this.textToSpeech.supported) return;
        this.textToSpeech.toggleEnabled();
        if (this.textToSpeech.enabled) this.speakLatestAvatar();
    }

    replayAvatar(message: ChatMessage): void {
        this.textToSpeech.setEnabled(true);
        this.textToSpeech.speak(message, this.session?.session_id);
    }

    stopSpeech(): void {
        this.textToSpeech.stop();
    }

    onComposerKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
        event.preventDefault();
        this.onSubmit();
    }

    ngAfterViewChecked(): void {
        const count = this.messages.length + (this.busy ? 1 : 0);
        if (count !== this.lastScrolledCount) {
            this.lastScrolledCount = count;
            const transcript = this.transcript?.nativeElement;
            if (transcript) transcript.scrollTop = transcript.scrollHeight;
        }
    }

    setUnityPlayerGender(playerGender: 'Male' | 'Female'): void {
        if (!this.unityInstance) {
            console.warn('Avatar is not loaded yet');
            return;
        }

        this.unityInstance.SendMessage(
            'Player',
            'SetPlayerTypeFromString',
            playerGender
        );
    }

    modifyAvatar(playerGender: 'MALE' | 'FEMALE', branchRank: string, skinTone: string, eyeColor: string, skinAge: string): void {
        if (!this.unityInstance) {
            console.warn('Avatar is not loaded yet');
            return;
        }

        var payload = {gender: playerGender, branchRank: branchRank, skinTone: skinTone, eyeColor: eyeColor, skinAge: skinAge}
        this.unityInstance.SendMessage(
            'Player',
            'ModifyAvatarJSON',
            JSON.stringify(payload),
        );

    }

    private syncUnityAppearance(): void {
        if (!this.unityInstance) return;
        this.avatarConfigured = false;
        try {
            const config = readAvatarConfiguration(this.session?.avatarConfiguration);
            if (config && config.roleKey !== this.session?.roleKey && this.session?.roleKey) {
                throw new Error('The avatar configuration does not match the active participant.');
            }
            const attributes = config?.attributes;
            const key = JSON.stringify([this.session?.session_id, config]);
            if (key !== this.unityAppearanceKey) {
                this.modifyAvatar(
                    attributes?.gender ?? UNITY_RENDER_DEFAULTS.gender,
                    attributes?.branchRank ?? UNITY_RENDER_DEFAULTS.branchRank,
                    attributes?.skinTone ?? UNITY_RENDER_DEFAULTS.skinTone,
                    attributes?.eyeColor ?? UNITY_RENDER_DEFAULTS.eyeColor,
                    attributes?.skinAge ?? UNITY_RENDER_DEFAULTS.skinAge,
                );
                this.unityAppearanceKey = key;
                this.unityEmotion = null;
            }
            this.avatarConfigured = true;
            const missingNotice = !config
                ? 'Character appearance is unavailable; showing a default avatar, not a confirmed likeness.'
                : config.unresolvedAttributes.length
                    ? `Using default visuals for unspecified appearance: ${config.unresolvedAttributes.join(', ')}. These are not confirmed character traits.`
                    : '';
            this.avatarConfigurationNotice = [missingNotice, ...(config?.notices || [])].filter(Boolean).join(' ');
        } catch (error) {
            console.error('Avatar configuration failed:', error);
            this.unityAppearanceKey = '';
            this.avatarConfigurationNotice = error instanceof Error ? error.message : 'Character appearance could not be applied.';
        }
    }
    playTTS(message: string, emotion?: string): void {
        var payload = {text: message, emotion: emotion};
        message = JSON.stringify(payload);
        
        if (!this.unityInstance) {
            console.warn('Avatar is not loaded yet');
            return;
        }
        this.unityInstance?.SendMessage(
            'Player',
            'SpeakText',
            message
        );
    }

    stopTTS(): void {
        if (!this.unityInstance) {
            console.warn('Avatar is not loaded yet');
            return;
        }

        this.unityInstance?.SendMessage(
            'Player',
            'CancelSpeech'
        );
    }

    playAudio(url: string): void {
        if (!this.unityInstance) {
            console.warn('Avatar is not loaded yet');
            return;
        }
        this.unityInstance?.SendMessage(
            'Player',
            'PlayAudioFromURL',
            url
        );
    }

    playEmotionAnim(emotion: string, intensity: number) {
        var payload = {animation: emotion, intensity: intensity};
        this.unityInstance?.SendMessage(
            'Player',
            'PlayEmotionJSON',
            JSON.stringify(payload)
        );
    }

    private syncUnityEmotion(): void {
        if (!this.unityInstance) return;
        const expression = this.avatarExpression;
        const legacy = expression ? null : this.strongestEmotion();
        const label = expression ? this.emotionLabel(expression.emotion) : legacy?.label;
        const intensity = expression?.intensity ?? legacy?.intensity ?? 0;
        if (!label || label === 'Anticipation' || !intensity) {
            if (this.unityEmotion) this.playEmotionAnim(this.unityEmotion.label, 0);
            this.unityEmotion = null;
            return;
        }
        if (this.unityEmotion?.label === label && this.unityEmotion.intensity === intensity) return;
        this.playEmotionAnim(label, intensity);
        this.unityEmotion = {label, intensity};
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['busy'] && this.busy) this.stopListening();
        if (changes['session'] && changes['session'].previousValue?.session_id !== this.session?.session_id) {
            this.stopListening();
            this.voiceError = '';
            this.textToSpeech.stop();
            this.lastSpokenMessageKey = '';
        }
        if (changes['session']) this.syncUnityAppearance();
        if (changes['messages'] || changes['session']) this.syncUnityEmotion();
        if (!changes['messages']) return;
        const latest = this.messages.at(-1);
        if (!latest || latest.role !== 'avatar' || latest.replyNotice) return;
        const key = `${this.messages.length}:${latest.text}`;
        if (changes['messages'].firstChange) {
            this.lastSpokenMessageKey = key;
            return;
        }
        if (key !== this.lastSpokenMessageKey) {
            this.lastSpokenMessageKey = key;
            this.textToSpeech.speak(latest, this.session?.session_id);
        }
    }

    ngOnDestroy(): void {
        this.unityDestroyed = true;
        this.removeUnityKeyboardBoundary();
        this.removeUnitySpeechBridge();

        const instance = this.unityInstance;
        this.unityInstance = null;
        if (instance) {
            void instance.Quit().catch(error => {
                console.error('Faled to close unity:', error);
            });
        }
        this.textToSpeech.stop();
        this.speechToText.stop();
    }

    speakLatestAvatar(): void {
        const latest = this.latestAvatar;
        if (latest) this.textToSpeech.speak(latest, this.session?.session_id);
    }

    private async loadUnity(): Promise<void> {
        const buildURL = '/unity/Build';
        const buildName = 'AvatarWebGL';

        const config = {
            dataUrl: `${buildURL}/${buildName}.data.unityweb`,
            frameworkUrl: `${buildURL}/${buildName}.framework.js.unityweb`,
            codeUrl: `${buildURL}/${buildName}.wasm.unityweb`,
            // Preserve the deployed loader's metadata defaults until a Unity export supplies them.
            companyName: 'Unity',
            productName: 'WebGL Player',
            productVersion: '1.0',
        };

        try {
            const script = document.createElement('script');
            script.src = `${buildURL}/${buildName}.loader.js`;

            await new Promise<void>((resolve, reject) => {
                script.onload = () => resolve();
                script.onerror = () =>
                    reject(new Error('Failed to load Unity loader'));

                document.body.appendChild(script);
            });

            if (this.unityDestroyed) return;

            const createUnityInstance = (
                window as Window & {
                    createUnityInstance?: UnityLoader;
                }
            ).createUnityInstance;

            if (!createUnityInstance) {
                throw new Error('Unity loader is unavailable');
            }

            const instance = await createUnityInstance(
                this.unityCanvas.nativeElement,
                config,
                (progress: number) => {
                    this.unityStatus = `Loading avatar... ${Math.round(progress * 100)}%`;
                }
            );
            if (this.unityDestroyed) {
                await instance.Quit();
                return;
            }

            this.unityInstance = instance;
            this.unityLoaded = true;
            this.unityStatus = 'Avatar ready';

            this.syncUnityAppearance();
            this.syncUnityEmotion();

            // Example usage of the playTTS method with emotion
            // this.playTTS("Testing Text-to-Speech: Hello, I am your avatar. How can I assist you today?", "Anger");
            console.log('Unity WebGL loaded successfully');
        } catch (error) {
            if (this.unityDestroyed) return;
            console.error('Unity WebGL Failed:', error);
            this.unityError = 'Failed to load avatar';
            this.unityStatus = 'Avatar unavailable';

        }
    }

}
