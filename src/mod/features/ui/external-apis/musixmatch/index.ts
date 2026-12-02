import axios, { type AxiosInstance, type AxiosRequestConfig } from "axios";
import { err, ok, type Result } from "neverthrow";
import { Md5 } from "ts-md5";
import type { AllMetaResponse } from "./models";
import { signRequestUrl } from "./utils";

const MUSIXMATCH_API_URL = "https://apic.musixmatch.com/ws/1.1/";

const baseApiParams = {
  app_id: "android-player-v1.0",
  country: "ru",
  format: "json",
};

interface MusixmatchApiConfig {
  usertoken?: string;
  cookie?: string;
}

class MusixmatchApi {
  private readonly client: AxiosInstance;
  private readonly usertoken: string;
  private readonly cookie: string;

  constructor(config: MusixmatchApiConfig = {}) {
    this.usertoken = config.usertoken ?? "250721b994519ea801e6582aeb61c797d5cecb501ed93b6c22e42d";
    this.cookie =
      config.cookie ??
      `x-mxm-token-guid=${Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join("")}; mxm-encrypted-token=; mxm-user-id=mxm:${Md5.hashStr(Math.random().toString())}`;

    this.client = axios.create({
      baseURL: MUSIXMATCH_API_URL,
      headers: {
        "Accept-Encoding": "gzip",
        "User-Agent": "Dalvik/2.1.0 (Linux; U; Android 9; ASUS_I005DA Build/PI)",
        "x-mxm-endpoint": "default",
      },
    });
  }

  private async request(
    path: string,
    params: URLSearchParams,
  ): Promise<Result<AxiosRequestConfig & { url: string }, string>> {
    const signed = await signRequestUrl(`${path}?${params.toString()}`);
    if (signed.isErr()) return err(signed.error.message);
    return ok({
      method: "GET",
      url: `${MUSIXMATCH_API_URL}${signed.value}`,
      headers: {
        "accept-encoding": "gzip",
        "x-mxm-endpoint": "background",
        Cookie: this.cookie,
      },
    });
  }

  async getAllMetaRequest(trackName: string, artistName: string, duration?: number) {
    const params = new URLSearchParams({
      ...baseApiParams,
      usertoken: this.usertoken,
      q_track: trackName,
      q_artist: artistName,
      tags: "scrobbling,notifications",
      f_subtitle_length_max_deviation: "1",
      subtitle_format: "dfxp",
      page_size: "1",
      optional_calls: "track.richsync,crowd.track.actions",
      scrobbling_package: "ru.yandex.music",
      language_iso_code: "1",
      part: "lyrics_crowd,user,lyrics_vote,lyrics_poll,track_lyrics_translation_status,lyrics_verified_by,labels,track_structure",
    });
    if (duration !== undefined && Number.isFinite(duration) && duration > 0) {
      params.set("f_subtitle_length", duration.toString());
      params.set("q_duration", duration.toString());
    }
    return this.request("macro.subtitles.get", params);
  }

  async getLyricsRequest(trackName: string, artistName: string) {
    return this.request(
      "track.lyrics.get",
      new URLSearchParams({ ...baseApiParams, usertoken: this.usertoken, q_track: trackName, q_artist: artistName }),
    );
  }

  async getSubtitleRequest(trackName: string, artistName: string) {
    return this.request(
      "track.subtitles.get",
      new URLSearchParams({
        ...baseApiParams,
        usertoken: this.usertoken,
        q_track: trackName,
        q_artist: artistName,
        subtitle_format: "dfxp",
      }),
    );
  }

  async getAllMeta(trackName: string, artistName: string, duration?: number): Promise<Result<AllMetaResponse, string>> {
    try {
      const config = await this.getAllMetaRequest(trackName, artistName, duration);
      if (config.isErr()) return err(config.error);
      const response = await this.client.request<AllMetaResponse>(config.value);
      const body = response.data as any;
      if (body?.message?.header?.status_code !== 200) return err(String(body?.message?.body ?? "Musixmatch API error"));
      return ok(body.message.body as AllMetaResponse);
    } catch (error: any) {
      return err(error.message);
    }
  }
}

export const musixmatchApi = new MusixmatchApi();
