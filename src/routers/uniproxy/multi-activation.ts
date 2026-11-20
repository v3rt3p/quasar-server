import { getLogger } from '../../logger'
import { StationInfoProvider } from '../../storage/types'

export class MultiActivationHandler {
  private readonly activationTimeMap: Map<string, number> = new Map()

  private readonly logger = getLogger<MultiActivationHandler>()

  constructor (private readonly storage: StationInfoProvider,
    private readonly timeThresholdMs: number) {}

  async allowActivation (deviceId: string): Promise<boolean> {
    this.activationTimeMap.set(deviceId, Date.now())

    const otherStations = await this.storage.getOtherWakeGroupStations(deviceId)

    this.logger.info(`Activation ${deviceId}, others: ${JSON.stringify(otherStations)}`)

    for (const stationId of otherStations) {
      const time = this.activationTimeMap.get(stationId)

      if (time !== undefined && time > Date.now() - this.timeThresholdMs) {
        this.logger.info(`Activation of ${deviceId} cancelled because of ${stationId}`)
        return false
      }
    }

    this.logger.info(`Activated ${deviceId}`)
    return true
  }
}
