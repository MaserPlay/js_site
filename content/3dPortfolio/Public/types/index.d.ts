import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { CityCameraController } from '../camera.mjs';

declare global {
    interface RenderContext {
        readonly scene: THREE.Scene;
        readonly camera: THREE.PerspectiveCamera;
        readonly controls: OrbitControls;
        // Camera context integration developed with ChatGPT assistance.
        readonly cameraController: CityCameraController;
    }

    interface Renderer {
        setSize(width: number, height: number): void;
        render(scene: THREE.Scene, camera: THREE.Camera): void;
    }

    interface ViewerSetupData {
        readonly canvasSelector: string;
        readonly initialCityPackUrl: string;
        readonly startingVehiclesCountGetter: () => number
        readonly pedestrianCountGetter: () => number
        readonly simulationSpeedModificator: (DeltaTime) => DeltaTime
    }

    interface ViewerModule {
        setup(
            viewer: Viewer,
            data: ViewerSetupData
        ): void | Promise<void>;
    }


    interface ViewerEventMap {
        loop: ViewerLoopEvent;
        beforeRender: ViewerEvent;
        resize: ViewerEvent;
    }

    interface UserData {
        readonly web_id: string
    }

    interface MouseInteractible {
        readonly opensOnPress?: boolean;
        readonly streetSign?: boolean;
        streetEntranceDistance?(eye: THREE.Vector3): number | undefined;
        isHovered(ray: THREE.Ray): boolean
        pickDistance?(ray: THREE.Ray): number | undefined;
        onClicked(ray: THREE.Ray): boolean;
    }
    
    type DeltaTime = number

    type ViewerEvents = keyof ViewerEventMap
    
    type PossibleVector3 = [number, number, number];
    type PossibleVector4 = [number, number, number, number];
    type PossibleQuaternion = PossibleVector4;
    
    type PossibleZAxisSide = "+Z" | "-Z";
    type PossibleYAxisSide = "+Y" | "-Y";
    type PossibleXAxisSide = "+X" | "-X";

    type Possible2DAxisSide = PossibleZAxisSide | PossibleXAxisSide
    type PossibleAxisSide = Possible2DAxisSide | PossibleYAxisSide
    
    type CoordinateUnits = "metres";
}