import { DataSource, EntitySchema, Repository } from 'typeorm'

import { mergeQuasarConfig, QuasarConfigPatch } from './config-patch'
import { generateGlagolSecurity, getDefaultQuasarConfig } from './defaults'
import { glagolSecurity, quasarConfig, StationInfo, StationInfoProvider, WakeGroupInfo } from './types'

export type TypeORMDatabaseStationInfoStorageConfig = {
  path: string
  type: 'sqlite'
} | {
  type: 'postgres',
  url: string
}

class Station {
  glagolSecurity: unknown
  id!: string
  name!: string
  networkInfo: unknown
  platform!: string
  quasarConfig: unknown
}

class WakeGroup {
  id!: number
  name!: string
  stations!: Station[]
}

const wakeGroupSchema = new EntitySchema<WakeGroup>({
  columns: {
    id: {
      generated: true,
      primary: true,
      type: 'int'
    },
    name: {
      type: 'text'
    }
  },
  name: 'WakeGroup',
  relations: {
    stations: {
      joinTable: true,
      target: () => Station,
      type: 'many-to-many'
    }
  },
  tableName: 'wake_group',
  target: WakeGroup
})

export class TypeORMDatabaseStationInfoStorage implements StationInfoProvider {
  private readonly dataSource: DataSource

  constructor (private readonly config: TypeORMDatabaseStationInfoStorageConfig) {
    this.dataSource = new DataSource({
      entities: [createStationEntitySchema(config.type), wakeGroupSchema],
      synchronize: true,
      ...(config.type === 'postgres'
        ? {
            type: 'postgres',
            url: config.url
          }
        : {
            database: config.path,
            type: 'better-sqlite3'
          })
    })
  }

  async createWakeGroup (name: string, duids: string[]): Promise<WakeGroupInfo> {
    const repo = this.dataSource.getRepository(WakeGroup)
    const wakeGroup = repo.create({
      name,
      stations: duids.map(duid => ({
        id: duid
      }))
    })
    await repo.save(wakeGroup)
    return toWakeGroupInfo(wakeGroup)
  }

  async deleteWakeGroup (id: string): Promise<void> {
    await this.dataSource.getRepository(WakeGroup).delete(Number.parseInt(id))
  }

  async getInfo (duid: string, platform: string): Promise<StationInfo> {
    const station = await this.getOrCreate(duid, platform)

    return toInfo(station)
  }

  async getOtherWakeGroupStations (duid: string): Promise<string[]> {
    const rows = await this.dataSource
      .getRepository(WakeGroup)
      .createQueryBuilder('wg')
      .innerJoin('wg.stations', 'current', 'current.id = :duid', { duid })
      .innerJoin('wg.stations', 'other', 'other.id != :duid', { duid })
      .select('other.id', 'id')
      .distinct(true)
      .getRawMany<{ id: string }>()

    return rows.map(row => row.id)
  }

  async getStationInfos (): Promise<StationInfo[]> {
    const stations = await this.dataSource.getRepository(Station).find()

    return stations.map(station => toInfo(station))
  }

  async getWakeGroups (): Promise<WakeGroupInfo[]> {
    const wakeGroups = await this.dataSource
      .getRepository(WakeGroup)
      .find({
        relations: {
          stations: true
        }
      })

    return wakeGroups.map(group => ({
      duids: group.stations.map(station => station.id),
      id: group.id.toString(),
      name: group.name
    }))
  }

  async initialize (): Promise<void> {
    await this.dataSource.initialize()

    await this.dataSource.transaction(async manager => {
      const repository = manager.getRepository(Station)

      const infos = await repository.find()
      for (const info of infos) {
        info.quasarConfig = quasarConfig.parse(info.quasarConfig)
      }
      await repository.save(infos)
    })
  }

  async updateNameAndQuasarConfig (duid: string, name: string | undefined,
    config: QuasarConfigPatch | undefined): Promise<StationInfo> {
    return toInfo(await this.dataSource.transaction(async manager => {
      const repository = manager.getRepository(Station)

      const existing = await repository.findOne({
        ...(this.config.type === 'sqlite' ? {} : { lock: { mode: 'pessimistic_write' } }),
        where: {
          id: duid
        }
      })

      if (!existing) {
        throw new Error('Station does not exist')
      }

      if (name !== undefined) {
        existing.name = name
      }
      if (config !== undefined) {
        existing.quasarConfig = mergeQuasarConfig(existing.quasarConfig, config)
      }

      await repository.save(existing)

      return existing
    }))
  }

  async updateNetworkInfo (duid: string, platform: string, networkInfo: unknown): Promise<StationInfo> {
    const station = await this.getOrCreate(duid, platform, async (repo, station) => {
      station.networkInfo = networkInfo
      await repo.save(station)
    })

    return toInfo(station)
  }

  async updateWakeGroup (
    id: string,
    name: string | undefined,
    duids: string[] | undefined
  ): Promise<WakeGroupInfo> {
    return this.dataSource.transaction(async manager => {
      const repo = manager.getRepository(WakeGroup)
      const realId = Number.parseInt(id, 10)

      const wakeGroup = await repo.findOne({
        relations: { stations: true },
        where: { id: realId }
      })

      if (!wakeGroup) {
        throw new Error('Wake group not found')
      }

      if (name !== undefined) {
        wakeGroup.name = name
      }

      if (duids !== undefined) {
        wakeGroup.stations = duids.map(id => ({ id } as Station))
      }

      await repo.save(wakeGroup)

      return toWakeGroupInfo(wakeGroup)
    })
  }

  private async getOrCreate (duid: string, platform: string,
    action?: (repo: Repository<Station>, station: Station) => Promise<void>): Promise<Station> {
    return await this.dataSource.transaction(async manager => {
      const repository = manager.getRepository(Station)

      const existing = await repository.findOne({
        where: {
          id: duid
        }
      })

      if (existing) {
        if (action) {
          await action(repository, existing)
        }

        return existing
      }

      const newInfo = repository.create({
        glagolSecurity: generateGlagolSecurity(),
        id: duid,
        name: `My Favourite Yandex Station No. ${Math.floor(Math.random() * 100_000)}`,
        networkInfo: null,
        platform,
        quasarConfig: getDefaultQuasarConfig()
      })
      await repository.save(newInfo)
      if (action) {
        await action(repository, newInfo)
      }
      return newInfo
    })
  }
}

function createStationEntitySchema (type: 'postgres' | 'sqlite'): EntitySchema<Station> {
  return new EntitySchema<Station>({
    columns: {
      glagolSecurity: {
        type: type === 'postgres' ? 'jsonb' : 'simple-json'
      },
      id: {
        primary: true,
        type: 'text'
      },
      name: {
        type: 'text'
      },
      networkInfo: {
        nullable: true,
        type: type === 'postgres' ? 'jsonb' : 'simple-json'
      },
      platform: {
        type: 'text'
      },
      quasarConfig: {
        type: type === 'postgres' ? 'jsonb' : 'simple-json'
      }
    },
    name: 'Station',
    tableName: 'stations',
    target: Station
  })
}

function toInfo (station: Station): StationInfo {
  return {
    duid: station.id,
    glagolSecurity: glagolSecurity.parse(station.glagolSecurity),
    name: station.name,
    networkInfo: station.networkInfo,
    platform: station.platform,
    quasarConfig: quasarConfig.parse(station.quasarConfig)
  }
}

function toWakeGroupInfo (wakeGroup: WakeGroup): WakeGroupInfo {
  return {
    duids: wakeGroup.stations.map(item => item.id),
    id: wakeGroup.id.toString(),
    name: wakeGroup.name
  }
}
