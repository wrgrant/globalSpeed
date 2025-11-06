import { between, clamp, extractClient, inverseLerp, lerp } from "src/utils/helper";
import { Popover } from "./Popover";
import { insertStyle } from "src/utils/nativeUtils";
import { ItcInit } from "src/types";
import { requestApplyMediaEvent } from "./applyMediaEvent";
import { createElement as m } from "src/utils/helper"
import styles from "./Interactive.css?raw"

const SLIDER_WIDTH = 100
const SLIDER_HEIGHT = 100 
const SLIDER_SHOW = false 

const REF_WIDTH = 10
const REF_HEIGHT = 10 
const REF_SHOW = true 

const BLEEDING = 50

export class Interactive extends Popover {
    lastDraw = -Infinity
    latestXy: ReturnType<typeof extractClient>
    inits: ItcInit[]
    sole: ItcInit
    // baseline normalised position (0..1) captured at invocation for relative mode
    baseNormal: number
    slider = document.createElement('div')
    ref = document.createElement('div')
    baseline = document.createElement('div')
    delta = document.createElement('div')
    cancelButton = m(`<button class="cancel"><svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 24 24" height="1em" width="1em" xmlns="http://www.w3.org/2000/svg"><path d="M5.72 5.72a.75.75 0 0 1 1.06 0L12 10.94l5.22-5.22a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734L13.06 12l5.22 5.22a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215L12 13.06l-5.22 5.22a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L10.94 12 5.72 6.78a.75.75 0 0 1 0-1.06Z"></path></svg></button>`) as HTMLButtonElement
    resetButton = m(`<button class="reset"><svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 24 24" height="1em" width="1em" xmlns="http://www.w3.org/2000/svg"><path fill="none" stroke-width="2" d="M20,8 C18.5974037,5.04031171 15.536972,3 12,3 C7.02943725,3 3,7.02943725 3,12 C3,16.9705627 7.02943725,21 12,21 L12,21 C16.9705627,21 21,16.9705627 21,12 M21,3 L21,9 L15,9"></path></svg></button>`) as HTMLButtonElement
    paused = false 
    isShowingReset = false 
    constructor() {
        super()
        this.ref.className = 'ref'
        this.slider.className = 'slider'

        this._div.appendChild(this.ref)
    this._div.appendChild(this.baseline)
    this._div.appendChild(this.delta)
        this._div.appendChild(this.slider)
        this._div.appendChild(this.cancelButton)
        this._div.appendChild(this.resetButton)
    

        insertStyle(styles, this._shadow)

        this.slider.style.top = `calc(50vh - ${SLIDER_HEIGHT * 0.5}px)`
        this.slider.style.height = `${SLIDER_HEIGHT}px`
        this.slider.style.width = `${SLIDER_WIDTH}px`
        this.slider.style.display = `${SLIDER_SHOW ? 'block' : 'none'}`

        this.ref.style.top = `calc(50vh - ${REF_HEIGHT * 0.5}px)`
        this.ref.style.height = `${REF_HEIGHT}px`
        this.ref.style.width = `${REF_WIDTH}px`
        this.ref.style.display = `${REF_SHOW ? 'block' : 'none'}`

        this.baseline.className = 'baseline'
        this.baseline.style.top = `calc(50vh - 2px)`
        this.baseline.style.display = 'none'

        this.delta.className = 'delta'
        this.delta.style.top = `calc(50vh - 8px)`
        this.delta.style.display = 'none'
        // add small arrows to delta for visual direction
        const arrowL = document.createElement('div')
        const arrowR = document.createElement('div')
        arrowL.className = 'arrow left'
        arrowR.className = 'arrow right'
        this.delta.appendChild(arrowL)
        this.delta.appendChild(arrowR)
    }
    released = false 
    release = () => { 
        this.stop()
        this._release()
    }
    start = (inits: ItcInit[]) => {
        this.paused = false 
        this.inits = inits
        this.sole = this.inits.length === 1 ? this.inits[0] : undefined
        if (!this.inits.length) return 
        // determine baseline normalised X position from last known pointer if available
        const usable = window.innerWidth - 2 * BLEEDING
        if (gvar.os?.eListen?.lastClientX != null) {
            const raw = (gvar.os.eListen.lastClientX - BLEEDING) / usable
            this.baseNormal = clamp(0, 1, raw)
        } else if (this.sole) {
            // fallback to showing the current value as baseline
            this.baseNormal = clamp(0, 1, inverseLerp(this.sole.sliderMin, this.sole.sliderMax, this.sole.original))
        } else {
            this.baseNormal = 0.5
        }

        // show reference dot only when there's a sole init and we're NOT in relative mode
        if (this.sole && !this.sole.relative && !this.sole.usePointerBaseline) {
            this.ref.style.transform = `translateX(calc((100vw - ${2 * BLEEDING}px) * ${inverseLerp(this.sole.sliderMin, this.sole.sliderMax, this.sole.original)} + ${BLEEDING}px - ${REF_WIDTH * 0.5}px))`
            this.ref.style.display = "block"
        } else {
            this.ref.style.display = "none"
        }

        // if any init requests pointer-baseline UI, show baseline indicator
        const showBaseline = this.inits.some(i => i.usePointerBaseline)
        const showVisualFeedback = this.inits.some(i => i.usePointerBaseline && (i.showVisualFeedback ?? true))
        if (showBaseline && showVisualFeedback) {
            const px = `calc((100vw - ${2 * BLEEDING}px) * ${this.baseNormal} + ${BLEEDING}px)`
            this.baseline.style.display = 'block'
            this.baseline.style.transform = `translateX(${px})`
            this.delta.style.display = 'block'
        } else {
            this.baseline.style.display = 'none'
            this.delta.style.display = 'none'
        }
        
        this.isShowingReset = this.inits.every(init => init.resetTo != null)
        this.resetButton.style.display = this.isShowingReset ? 'inline-block' : 'none'
        if (this.inits.some(init => init.kb.command === "seek" && !init.wasPaused && init.kb.pauseWhileScrubbing)) {
            let init = this.inits.find(init => init.mediaKey)
            requestApplyMediaEvent(init.mediaTabInfo.tabId, init.mediaTabInfo.frameId, init.mediaKey, {type: "PAUSE", state: "on"})
            this.paused = true 
        }
        this._update(true)
        
        this.inits.some(init => init.dontReleaseKeyUp) || gvar.os.eListen.keyUpCbs.add(this.handleKeyUp)
        gvar.os.eListen.pointerMoveCbs.add(this.handlePointerMove)
        gvar.os.eListen.pointerUpCbs.add(this.handlePointerUp)
        gvar.os.eListen.touchMoveCbs.add(this.handlePointerMove)
        gvar.os.eListen.touchEndCbs.add(this.handlePointerUp)

        gvar.os.eListen.touchStartCbs.add(this.handleGuard)
        gvar.os.eListen.touchEndCbs.add(this.handleGuard)
        gvar.os.eListen.touchMoveCbs.add(this.handleGuard)
        gvar.os.eListen.mouseDownCbs.add(this.handleGuard)
        gvar.os.eListen.mouseUpCbs.add(this.handleGuard)
        gvar.os.eListen.mouseMoveCbs.add(this.handleGuard)
        gvar.os.eListen.clickCbs.add(this.handleGuard)
        gvar.os.eListen.dblClickCbs.add(this.handleGuard)
    }
    stop = () => {
        if (this.paused) {
            let init = this.inits.find(init => init.mediaKey)
            requestApplyMediaEvent(init.mediaTabInfo.tabId, init.mediaTabInfo.frameId, init.mediaKey, {type: "PAUSE", state: "off"})
            this.paused = false 
        }
        
        delete this.latestXy
        gvar.os.eListen.keyUpCbs.delete(this.handleKeyUp)
        gvar.os.eListen.pointerMoveCbs.delete(this.handlePointerMove)
        gvar.os.eListen.pointerUpCbs.delete(this.handlePointerUp)
        gvar.os.eListen.touchMoveCbs.delete(this.handlePointerMove)
        gvar.os.eListen.touchEndCbs.delete(this.handlePointerUp)

        gvar.os.eListen.touchStartCbs.delete(this.handleGuard)
        gvar.os.eListen.touchEndCbs.delete(this.handleGuard)
        gvar.os.eListen.touchMoveCbs.delete(this.handleGuard)
        gvar.os.eListen.mouseDownCbs.delete(this.handleGuard)
        gvar.os.eListen.mouseUpCbs.delete(this.handleGuard)
        gvar.os.eListen.mouseMoveCbs.delete(this.handleGuard)
        gvar.os.eListen.clickCbs.delete(this.handleGuard)
        gvar.os.eListen.dblClickCbs.delete(this.handleGuard)
        this._update(false)
    }
    handleKeyUp = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
            this.cancel()
            return 
        }

        this.latestXy && this.draw(this.latestXy, true)
        this.stop()
    }
    isAtCancel = (xy: ReturnType<typeof extractClient>) => {
        let b = this.cancelButton.getBoundingClientRect()
        if (!b.width) return 
        if (
            between(b.x, b.x + b.width, xy.clientX) && 
            between(b.y, b.y + b.height, xy.clientY)
        ) return true 
    }
    isAtReset = (xy: ReturnType<typeof extractClient>) => {
        if (!this.isShowingReset) return 
        let b = this.resetButton.getBoundingClientRect()
        if (!b.width) return 
        if (
            between(b.x, b.x + b.width, xy.clientX) && 
            between(b.y, b.y + b.height, xy.clientY)
        ) return true 
        
    }
    preventDefault = (e: Event) => {
        e.cancelable && e.preventDefault()
        e.stopImmediatePropagation()
    }
    handleGuard = (e: MouseEvent | TouchEvent) => {
        e.cancelable && e.preventDefault()
        e.stopImmediatePropagation()
    }
    handlePointerMove = (e: PointerEvent | TouchEvent) => {
        this.preventDefault(e)
        if (e instanceof PointerEvent && e.pointerType !== "mouse") {
            return
        }
        let xy = extractClient(e)
        if (this.isAtCancel(xy)) {
            this.cancel()
            return 
        }
        if (this.isAtReset(xy)) {
            this.reset()
            return 
        }
        this.latestXy = xy
        const now = Date.now()
        if ((now - this.lastDraw) < 200) return 
        this.draw(xy)
    }
    handlePointerUp = (e: PointerEvent | TouchEvent) => {
        if (e instanceof PointerEvent && e.pointerType !== "mouse") {
            this.preventDefault(e)
            return
        }
        this.latestXy = extractClient(e)
        if (this.latestXy.clientX != null) {
            this.draw(this.latestXy, true)
        }
        this.stop()
        this.preventDefault(e)
    }
    draw = (xy: ReturnType<typeof extractClient>, final?: boolean) => {
        const normal = clamp(0, 1, (xy.clientX - BLEEDING) / (window.innerWidth - 2 * BLEEDING))
        
        // const init = this.init
        for (let init of this.inits) {
            const dry = init.seekOnce && !final
            // If either the init requests relative mode or the background requested
            // pointer-baseline mode, treat movement as relative delta from baseline.
            if (init.relative || init.usePointerBaseline) {
                const base = this.baseNormal ?? 0.5
                const deltaNormal = (normal - base) * 2
                // step should be defined; if not, best-effort fallback to slider range
                const step = init.step ?? ((init.sliderMax != null && init.sliderMin != null) ? (init.sliderMax - init.sliderMin) / 2 : 1)
                this.send(init, deltaNormal * step, true, dry)
            } else {
                const newValue = lerp(init.sliderMin, init.sliderMax, normal)
                this.send(init, newValue, false, dry)
            }
        }
        
        if (SLIDER_SHOW) this.slider.style.transform = `translateX(calc((100vw - ${2 * BLEEDING}px) * ${normal} + ${BLEEDING}px - ${SLIDER_WIDTH * 0.5}px))`
        // update baseline/delta visuals if visible
        const showVisualFeedback = this.inits.some(i => i.usePointerBaseline && (i.showVisualFeedback ?? true))
        if (this.delta.style.display === 'block' && showVisualFeedback) {
            const usable = window.innerWidth - 2 * BLEEDING
            const basePx = BLEEDING + (this.baseNormal ?? 0.5) * usable
            const curPx = BLEEDING + normal * usable
            const left = Math.min(basePx, curPx)
            const width = Math.abs(curPx - basePx)
            this.delta.style.left = `${left}px`
            this.delta.style.width = `${width}px`
        }
        return 
    }
    cancel = () => {
        this.inits.forEach(init => {
            this.send(init, 0, true)            
        })
        this.stop()
    }
    reset = () => {
        if (!this.isShowingReset) return 
        for (let init of this.inits) {
            init.resetTo != null && this.send(init, init.resetTo)
        }
        this.stop()
    }
    send = (init: ItcInit, newValue: number, relative?: boolean, dry?: boolean) => {
        chrome.runtime.sendMessage({type: 'SET_STATEFUL', init: {
            mediaKey: init.mediaKey,
            mediaTabInfo: init.mediaTabInfo,
            tabInfo: gvar.tabInfo,
            shouldShow: init.shouldShow,
            value: init.original == null ? null : (relative ? (init.original + newValue) : newValue),
            valueAlt: init.originalAlt == null ? null : (relative ? (init.originalAlt + newValue) : newValue),
            kb: init.kb,
            dry,
            showAlt: true,
            wasRelative: init.relative,
            mediaDuration: init.mediaDuration
        }} as Messages)
    }
}


export type InteractiveOpts = {
    pauseWhileSeeking?: boolean,
    seekOnce?: boolean,
    relative?: number
}