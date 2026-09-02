import analyze from './analyze';
import channel from './channel';
import history from './history';
import iptv from './iptv';
import ktv from './ktv';
import media from './media';
import plugin from './plugin';
import setting from './setting';
import site from './site';
import star from './star';

interface ICrudService {
  analyze: typeof analyze;
  channel: typeof channel;
  history: typeof history;
  iptv: typeof iptv;
  ktv: typeof ktv;
  media: typeof media;
  plugin: typeof plugin;
  setting: typeof setting;
  site: typeof site;
  star: typeof star;
}

const crudService: ICrudService = {
  analyze,
  channel,
  history,
  iptv,
  ktv,
  media,
  plugin,
  setting,
  site,
  star,
};

export default crudService;
