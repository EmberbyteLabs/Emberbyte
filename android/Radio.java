package org.emberbytelabs.emberbyte;

import android.annotation.SuppressLint;
import android.bluetooth.*;
import android.bluetooth.le.*;
import android.content.Context;
import android.os.*;
import android.util.Base64;
import java.util.Arrays;
import java.util.Collections;
import java.util.UUID;

// One discovery window, one peer. Android callbacks are serialized on the main
// looper. Every callback rechecks liveness after being posted to that looper.
@SuppressLint("MissingPermission")
@SuppressWarnings("deprecation")
final class Radio {
    interface Listener { void event(String kind,String data); }
    private static final UUID SERVICE=UUID.fromString("6b1a2f50-9c2d-4d97-8f52-39ce6c00b750");
    private static final UUID INPUT=UUID.fromString("6b1a2f51-9c2d-4d97-8f52-39ce6c00b750");
    private static final UUID OUTPUT=UUID.fromString("6b1a2f52-9c2d-4d97-8f52-39ce6c00b750");
    private static final UUID CCCD=UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private static final int OK=BluetoothGatt.GATT_SUCCESS, FAIL=BluetoothGatt.GATT_FAILURE;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Context app;
    private final Listener listener;
    final String token;
    private BluetoothLeScanner scanner;
    private BluetoothLeAdvertiser advertiser;
    private BluetoothGatt gatt;
    private BluetoothGattServer server;
    private BluetoothDevice peer;
    private BluetoothGattCharacteristic writer, notifier;
    private boolean running=true, subscribed, ready, writing, discovering;
    private int capacity=20;

    Radio(Context context,String run,Listener output) {
        app=context.getApplicationContext();
        token=run;
        listener=output;
    }

    private void safe(Runnable action) {
        if (!running) return;
        try { action.run(); }
        catch (SecurityException denied) { finish("denied"); }
        catch (RuntimeException unavailable) { finish("closed"); }
    }
    private void queue(Runnable action) { main.post(()->safe(action)); }
    private void emit(String type) { listener.event(type,""); }
    private void finish(String type) {
        if (!running) return;
        stop();
        emit(type);
    }
    void stop() {
        if (!running) return;
        running=false;
        main.removeCallbacksAndMessages(null);
        if (scanner!=null) try { scanner.stopScan(scan); } catch (RuntimeException ignored) {}
        if (advertiser!=null) try { advertiser.stopAdvertising(advert); } catch (RuntimeException ignored) {}
        if (gatt!=null) {
            try { gatt.disconnect(); } catch (RuntimeException ignored) {}
            try { gatt.close(); } catch (RuntimeException ignored) {}
        }
        if (server!=null) {
            if (peer!=null) try { server.cancelConnection(peer); } catch (RuntimeException ignored) {}
            try { server.close(); } catch (RuntimeException ignored) {}
        }
    }

    void start(boolean discover) {
        safe(()->{
            BluetoothManager manager=app.getSystemService(BluetoothManager.class);
            BluetoothAdapter adapter=manager==null?null:manager.getAdapter();
            if (adapter==null || !adapter.isEnabled()) { finish("unavailable"); return; }
            if (discover) {
                scanner=adapter.getBluetoothLeScanner();
                if (scanner==null) { finish("unavailable"); return; }
                ScanFilter filter=new ScanFilter.Builder().setServiceUuid(new ParcelUuid(SERVICE)).build();
                ScanSettings settings=new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build();
                scanner.startScan(Collections.singletonList(filter),settings,scan);
                emit("searching");
            } else {
                advertiser=adapter.getBluetoothLeAdvertiser();
                if (advertiser==null) { finish("no-advertising"); return; }
                server=manager.openGattServer(app,peripheral);
                if (server==null) { finish("no-advertising"); return; }
                BluetoothGattService service=new BluetoothGattService(SERVICE,BluetoothGattService.SERVICE_TYPE_PRIMARY);
                service.addCharacteristic(new BluetoothGattCharacteristic(INPUT,
                    BluetoothGattCharacteristic.PROPERTY_WRITE,BluetoothGattCharacteristic.PERMISSION_WRITE));
                notifier=new BluetoothGattCharacteristic(OUTPUT,BluetoothGattCharacteristic.PROPERTY_NOTIFY,0);
                notifier.addDescriptor(new BluetoothGattDescriptor(CCCD,
                    BluetoothGattDescriptor.PERMISSION_WRITE|BluetoothGattDescriptor.PERMISSION_READ));
                service.addCharacteristic(notifier);
                if (!server.addService(service)) finish("no-advertising");
            }
        });
    }
    private void open() {
        if (ready) { finish("closed"); return; }
        ready=true;
        listener.event("open",Integer.toString(capacity));
    }
    private void receive(byte[] bytes) {
        if (!ready || bytes==null || bytes.length<2 || bytes.length>180) { finish("closed"); return; }
        listener.event("packet",Base64.encodeToString(bytes,Base64.NO_WRAP));
    }
    private void sent(int status) {
        if (!writing || status!=OK) { finish("closed"); return; }
        writing=false;
        emit("sent");
    }
    void write(byte[] bytes) {
        safe(()->{
            if (!ready || writing || bytes.length<2 || bytes.length>capacity) { finish("closed"); return; }
            writing=true;
            boolean accepted;
            if (gatt!=null) {
                if (Build.VERSION.SDK_INT>=33) {
                    accepted=gatt.writeCharacteristic(writer,bytes,BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT)
                        ==BluetoothStatusCodes.SUCCESS;
                } else {
                    writer.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
                    accepted=writer.setValue(bytes) && gatt.writeCharacteristic(writer);
                }
            } else {
                if (Build.VERSION.SDK_INT>=33) {
                    accepted=server.notifyCharacteristicChanged(peer,notifier,false,bytes)==BluetoothStatusCodes.SUCCESS;
                } else {
                    accepted=notifier.setValue(bytes) && server.notifyCharacteristicChanged(peer,notifier,false);
                }
            }
            if (!accepted) finish("closed");
        });
    }

    private final ScanCallback scan=new ScanCallback() {
        @Override public void onScanResult(int type,ScanResult result) {
            queue(()->{
                if (peer!=null || !result.isConnectable()) return;
                peer=result.getDevice();
                scanner.stopScan(scan);
                scanner=null;
                emit("found");
                gatt=peer.connectGatt(app,false,central,BluetoothDevice.TRANSPORT_LE);
                if (gatt==null) finish("closed");
            });
        }
        @Override public void onScanFailed(int error) { queue(()->finish("closed")); }
    };

    private void discover() {
        if (discovering) return;
        discovering=true;
        if (!gatt.discoverServices()) finish("closed");
    }
    private final BluetoothGattCallback central=new BluetoothGattCallback() {
        @Override public void onConnectionStateChange(BluetoothGatt client,int status,int state) {
            queue(()->{
                if (status!=OK || state==BluetoothProfile.STATE_DISCONNECTED) { finish("closed"); return; }
                if (state==BluetoothProfile.STATE_CONNECTED) {
                    if (!client.requestMtu(185)) discover();
                    else main.postDelayed(()->safe(Radio.this::discover),2200);
                }
            });
        }
        @Override public void onMtuChanged(BluetoothGatt client,int mtu,int status) {
            queue(()->{
                if (!ready && status==OK && mtu>=23) capacity=Math.min(180,mtu-3);
                discover();
            });
        }
        @Override public void onServicesDiscovered(BluetoothGatt client,int status) {
            queue(()->{
                BluetoothGattService service=client.getService(SERVICE);
                if (status!=OK || service==null) { finish("closed"); return; }
                writer=service.getCharacteristic(INPUT);
                BluetoothGattCharacteristic read=service.getCharacteristic(OUTPUT);
                BluetoothGattDescriptor cccd=read==null ? null : read.getDescriptor(CCCD);
                if (writer==null || (writer.getProperties()&BluetoothGattCharacteristic.PROPERTY_WRITE)==0
                    || cccd==null || (read.getProperties()&BluetoothGattCharacteristic.PROPERTY_NOTIFY)==0
                    || !client.setCharacteristicNotification(read,true)) { finish("closed"); return; }
                byte[] on=BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE;
                boolean accepted=Build.VERSION.SDK_INT>=33 ?
                    client.writeDescriptor(cccd,on)==BluetoothStatusCodes.SUCCESS :
                    cccd.setValue(on) && client.writeDescriptor(cccd);
                if (!accepted) finish("closed");
            });
        }
        @Override public void onDescriptorWrite(BluetoothGatt client,BluetoothGattDescriptor descriptor,int status) {
            queue(()->{
                if (status==OK && CCCD.equals(descriptor.getUuid())) open();
                else finish("closed");
            });
        }
        @Override public void onCharacteristicWrite(BluetoothGatt client,BluetoothGattCharacteristic ch,int status) {
            queue(()->sent(INPUT.equals(ch.getUuid()) ? status : FAIL));
        }
        @Override public void onCharacteristicChanged(BluetoothGatt client,BluetoothGattCharacteristic ch,byte[] bytes) {
            if (OUTPUT.equals(ch.getUuid())) queue(()->receive(bytes));
        }
        @Override public void onCharacteristicChanged(BluetoothGatt client,BluetoothGattCharacteristic ch) {
            byte[] data=ch.getValue();
            if (Build.VERSION.SDK_INT<33 && data!=null) onCharacteristicChanged(client,ch,data.clone());
        }
    };

    private final AdvertiseCallback advert=new AdvertiseCallback() {
        @Override public void onStartSuccess(AdvertiseSettings settings) { queue(()->emit("searching")); }
        @Override public void onStartFailure(int code) { queue(()->finish("no-advertising")); }
    };

    private final BluetoothGattServerCallback peripheral=new BluetoothGattServerCallback() {
        @Override public void onServiceAdded(int status,BluetoothGattService service) {
            queue(()->{
                if (status!=OK || !SERVICE.equals(service.getUuid())) { finish("no-advertising"); return; }
                AdvertiseSettings settings=new AdvertiseSettings.Builder().setConnectable(true)
                    .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
                    .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_MEDIUM).build();
                AdvertiseData data=new AdvertiseData.Builder().setIncludeDeviceName(false)
                    .setIncludeTxPowerLevel(false).addServiceUuid(new ParcelUuid(SERVICE)).build();
                advertiser.startAdvertising(settings,data,advert);
            });
        }
        @Override public void onConnectionStateChange(BluetoothDevice device,int status,int state) {
            queue(()->{
                if (state==BluetoothProfile.STATE_CONNECTED && status==OK) {
                    if (peer!=null) {
                        if (!device.equals(peer)) server.cancelConnection(device);
                        return;
                    }
                    peer=device;
                    advertiser.stopAdvertising(advert);
                    advertiser=null;
                    emit("found");
                } else if (device.equals(peer) && (state==BluetoothProfile.STATE_DISCONNECTED || status!=OK)) {
                    finish("closed");
                }
            });
        }
        @Override public void onMtuChanged(BluetoothDevice device,int mtu) {
            queue(()->{ if (device.equals(peer) && mtu>=23 && !ready) capacity=Math.min(180,mtu-3); });
        }
        @Override public void onDescriptorReadRequest(BluetoothDevice device,int id,int offset,
                                                       BluetoothGattDescriptor descriptor) {
            queue(()->{
                boolean ok=device.equals(peer) && offset==0 && CCCD.equals(descriptor.getUuid());
                byte[] value=subscribed ? BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE :
                    BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE;
                server.sendResponse(device,id,ok ? OK : FAIL,0,ok ? value : null);
            });
        }
        @Override public void onDescriptorWriteRequest(BluetoothDevice device,int id,BluetoothGattDescriptor descriptor,
                boolean prepared,boolean response,int offset,byte[] bytes) {
            queue(()->{
                boolean enable=Arrays.equals(bytes,BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                boolean disable=Arrays.equals(bytes,BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE);
                boolean ok=device.equals(peer) && !prepared && offset==0 && CCCD.equals(descriptor.getUuid())
                    && OUTPUT.equals(descriptor.getCharacteristic().getUuid()) && (enable||disable);
                if (response) server.sendResponse(device,id,ok ? OK : FAIL,0,null);
                if (!ok) return;
                subscribed=enable;
                if (disable) finish("closed");
            });
        }
        @Override public void onCharacteristicWriteRequest(BluetoothDevice device,int id,BluetoothGattCharacteristic ch,
                boolean prepared,boolean response,int offset,byte[] bytes) {
            queue(()->{
                boolean ok=device.equals(peer) && subscribed && !prepared && response && offset==0 &&
                    INPUT.equals(ch.getUuid()) && bytes!=null && bytes.length>=2 && bytes.length<=180;
                if (response) server.sendResponse(device,id,ok ? OK : FAIL,0,null);
                if (!ok) return;
                // Wait until the central has observed its successful subscription.
                if (!ready) open();
                receive(bytes);
            });
        }
        @Override public void onExecuteWrite(BluetoothDevice device,int id,boolean execute) {
            queue(()->server.sendResponse(device,id,FAIL,0,null));
        }
        @Override public void onNotificationSent(BluetoothDevice device,int status) {
            queue(()->{ if (device.equals(peer)) sent(status); });
        }
    };
}
